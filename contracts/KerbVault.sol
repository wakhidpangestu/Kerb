// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {FHESafeMath} from "@openzeppelin/confidential-contracts/utils/FHESafeMath.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {IVendorGate} from "./interfaces/IVendorGate.sol";
import {IPasskeyVerifier} from "./interfaces/IPasskeyVerifier.sol";
import {SaltedVendorGate} from "./gates/SaltedVendorGate.sol";

/// @title KerbVault
/// @notice Out-of-band spending firewall for autonomous AI agents. Holds an ERC-7984 confidential token (cUSDCMock on
///         BSC Testnet) and lets each agent compartment `k` spend only within encrypted per-tx and per-epoch caps,
///         only to allowlisted vendors. Policy changes need the human's Passkey (WebAuthn, UP=1 and UV=1); the agent
///         key can only call `spend`.
///
/// Confidentiality design (what is public / encrypted / who decrypts):
///  - PUBLIC: compartment ids, agentSigner, vendorGate, vendorPolicyRoot, cooldown, epoch start, nonces, timestamps,
///    recipient, catId, h402, the vendor-gate answer `vZk`, emergencyPaused, token address, event handles.
///  - ENCRYPTED (euint64/ebool): maxPerTx (L_tx), dailyBudget (L_day), spentInWindow (S_k), frozen, softPaused, and the
///    settled amount of every spend.
///  - WHO DECRYPTS: ownerViewer (all policy/state handles + settled amounts); recipient (only the `transferred`
///    handle paid to it, granted by the ERC-7984 token itself); auditor (only settled amounts after a Passkey grant).
///    agentSigner never gets ACL on anything. Nothing is ever made publicly decryptable.
///
/// Window: FIXED-EPOCH (tumbling) window of EPOCH_DURATION = 86400 s, not a sliding window. A compromised agent
/// can spend up to L_day just before a boundary and up to L_day again just after it (<= 2 * L_day in a short
/// interval). Accepted trade-off to keep O(1) FHE cost.
contract KerbVault is ZamaBscConfig, ReentrancyGuard {
    // ---------------------------------------------------------------- types
    struct SpendIntent {
        address recipient;
        uint32 catId;
        bytes32 h402; // hash of the HTTP 402 invoice / request being paid
        uint64 deadline;
        uint64 nonce;
    }

    struct SessionConfig {
        address agentSigner;
        address vendorGate;
        bytes32 vendorPolicyRoot;
        uint32 minCooldownSec;
    }

    struct Session {
        address agentSigner;
        address vendorGate;
        bytes32 vendorPolicyRoot;
        uint64 windowStart;
        uint64 lastTxAt;
        uint32 minCooldownSec;
        uint64 nonce;
        bool active;
        address auditor;
        euint64 encMaxPerTx;
        euint64 encDailyBudget;
        euint64 encSpentInWindow;
        ebool encFrozen;
        ebool encSoftPaused;
    }

    // ---------------------------------------------------------------- constants
    uint64 public constant EPOCH_DURATION = 86400;
    uint256 public constant GATE_GAS = 50_000;
    bytes32 public constant ADMIN_DOMAIN = keccak256("KERB_ADMIN_V1");

    // ---------------------------------------------------------------- immutables / state
    IERC7984 public immutable TOKEN;
    IPasskeyVerifier public immutable PASSKEY_VERIFIER;
    address public immutable OWNER_VIEWER;

    bytes32 public passkeyX;
    bytes32 public passkeyY;
    uint256 public adminNonce;
    bool public emergencyPaused;

    euint64 private _encTotalDeposited;
    mapping(bytes32 k => Session) private _sessions;
    mapping(bytes32 challengeKey => bool) public usedChallengeHashes;

    // ---------------------------------------------------------------- events (handles + public metadata only)
    event SessionConfigured(bytes32 indexed k, address indexed agentSigner, address vendorGate, bytes32 vendorPolicyRoot);
    event SessionUnfrozen(bytes32 indexed k);
    event EmergencyPauseSet(bool paused);
    event AuditorSet(bytes32 indexed k, address indexed auditor);
    event PasskeyRotated(bytes32 qx, bytes32 qy);
    event TreasuryDeposited(address indexed from, bytes32 transferredHandle);
    event EpochRolled(bytes32 indexed k, uint64 windowStart);
    /// @dev Same event for every outcome. `settledHandle` is the ERC-7984 `transferred` handle (encrypted amount
    ///      actually moved, 0 when blocked) or bytes32(0) when the public vendor gate rejected.
    event SpendSettled(bytes32 indexed k, address indexed recipient, bytes32 indexed h402, bytes32 settledHandle);

    // ---------------------------------------------------------------- errors (all on public inputs only)
    error EmergencyPaused();
    error SessionInactive();
    error NotAgent();
    error Expired();
    error BadNonce();
    error Cooldown();
    error ChallengeReplayed();
    error PasskeyInvalid();
    error InsufficientGasForGate();
    error ZeroAddress();

    // ---------------------------------------------------------------- constructor
    constructor(IERC7984 token, IPasskeyVerifier verifier, address ownerViewer, bytes32 qx, bytes32 qy) {
        if (address(token) == address(0) || address(verifier) == address(0) || ownerViewer == address(0)) {
            revert ZeroAddress();
        }
        TOKEN = token;
        PASSKEY_VERIFIER = verifier;
        OWNER_VIEWER = ownerViewer;
        passkeyX = qx;
        passkeyY = qy;
    }

    // ================================================================ Passkey admin
    /// @notice Challenge the human's Passkey must sign for an admin action.
    function adminChallenge(bytes4 selector, bytes32 paramsHash) public view returns (bytes32) {
        return keccak256(abi.encode(ADMIN_DOMAIN, block.chainid, address(this), selector, adminNonce, paramsHash));
    }

    function _requirePasskey(bytes4 selector, bytes32 paramsHash, IPasskeyVerifier.PasskeyProof calldata auth) private {
        bytes32 challenge = adminChallenge(selector, paramsHash);
        if (!PASSKEY_VERIFIER.verify(challenge, auth, passkeyX, passkeyY)) revert PasskeyInvalid();
        unchecked {
            ++adminNonce;
        }
    }

    /// @notice Create or reconfigure compartment `k`. Resets the epoch, spend, frozen and softPaused state.
    /// @dev Encrypted inputs must be encrypted for (this vault, msg.sender). The Passkey signs over the input handles,
    ///      so a relayer (or the agent) cannot swap ciphertexts under a valid signature.
    function configureSession(
        bytes32 k,
        SessionConfig calldata cfg,
        externalEuint64 extMaxPerTx,
        externalEuint64 extDailyBudget,
        bytes calldata inputProof,
        IPasskeyVerifier.PasskeyProof calldata auth
    ) external nonReentrant {
        bytes32 paramsHash = keccak256(abi.encode(k, cfg, extMaxPerTx, extDailyBudget));
        _requirePasskey(this.configureSession.selector, paramsHash, auth);
        if (cfg.agentSigner == address(0) || cfg.vendorGate == address(0)) revert ZeroAddress();

        Session storage s = _sessions[k];
        s.agentSigner = cfg.agentSigner;
        s.vendorGate = cfg.vendorGate;
        s.vendorPolicyRoot = cfg.vendorPolicyRoot;
        s.minCooldownSec = cfg.minCooldownSec;
        s.windowStart = uint64(block.timestamp);
        s.active = true;

        s.encMaxPerTx = _keep(FHE.fromExternal(extMaxPerTx, inputProof));
        s.encDailyBudget = _keep(FHE.fromExternal(extDailyBudget, inputProof));
        s.encSpentInWindow = _keep(FHE.asEuint64(0));
        s.encFrozen = _keep(FHE.asEbool(false));
        s.encSoftPaused = _keep(FHE.asEbool(false));

        emit SessionConfigured(k, cfg.agentSigner, cfg.vendorGate, cfg.vendorPolicyRoot);
    }

    /// @notice Write vendor commitments into a SaltedVendorGate owned by this vault.
    function setVendorCommitments(
        SaltedVendorGate gate,
        bytes32 policyRoot,
        bytes32[] calldata commitments,
        bool allowed,
        IPasskeyVerifier.PasskeyProof calldata auth
    ) external nonReentrant {
        bytes32 paramsHash = keccak256(abi.encode(address(gate), policyRoot, commitments, allowed));
        _requirePasskey(this.setVendorCommitments.selector, paramsHash, auth);
        gate.setCommitments(policyRoot, commitments, allowed);
    }

    /// @notice Clear the hard freeze and the soft pause of compartment `k`.
    function unfreezeSession(bytes32 k, IPasskeyVerifier.PasskeyProof calldata auth) external nonReentrant {
        _requirePasskey(this.unfreezeSession.selector, keccak256(abi.encode(k)), auth);
        Session storage s = _sessions[k];
        if (!s.active) revert SessionInactive();
        s.encFrozen = _keep(FHE.asEbool(false));
        s.encSoftPaused = _keep(FHE.asEbool(false));
        emit SessionUnfrozen(k);
    }

    /// @notice Global kill switch (Layer 3). Blocks every compartment's `spend` before any FHE work.
    function setEmergencyPause(bool paused, IPasskeyVerifier.PasskeyProof calldata auth) external nonReentrant {
        _requirePasskey(this.setEmergencyPause.selector, keccak256(abi.encode(paused)), auth);
        emergencyPaused = paused;
        emit EmergencyPauseSet(paused);
    }

    /// @notice Selective disclosure: `auditor` gets ACL on the settled amount of FUTURE spends of `k` only.
    ///         No access to caps, budget, spent counter or flags. address(0) stops future grants (past grants stay).
    function grantAuditorAccess(bytes32 k, address auditor, IPasskeyVerifier.PasskeyProof calldata auth) external nonReentrant {
        _requirePasskey(this.grantAuditorAccess.selector, keccak256(abi.encode(k, auditor)), auth);
        _sessions[k].auditor = auditor;
        emit AuditorSet(k, auditor);
    }

    function rotatePasskey(bytes32 qx, bytes32 qy, IPasskeyVerifier.PasskeyProof calldata auth) external nonReentrant {
        _requirePasskey(this.rotatePasskey.selector, keccak256(abi.encode(qx, qy)), auth);
        passkeyX = qx;
        passkeyY = qy;
        emit PasskeyRotated(qx, qy);
    }

    // ================================================================ treasury
    /// @notice Pull confidential tokens from msg.sender into the shared treasury.
    /// @dev msg.sender must first call `TOKEN.setOperator(address(this), until)`. Credits the amount the token
    ///      reports as transferred (an encrypted 0 if the sender could not pay), never the requested amount.
    function depositTreasury(externalEuint64 encAmt, bytes calldata inputProof) external nonReentrant returns (euint64 transferred) {
        euint64 amt = FHE.fromExternal(encAmt, inputProof);
        FHE.allowTransient(amt, address(TOKEN));
        transferred = TOKEN.confidentialTransferFrom(msg.sender, address(this), amt);

        _encTotalDeposited = _keep(
            FHE.isInitialized(_encTotalDeposited) ? FHE.add(_encTotalDeposited, transferred) : transferred
        );
        FHE.allow(transferred, OWNER_VIEWER);
        emit TreasuryDeposited(msg.sender, euint64.unwrap(transferred));
    }

    // ================================================================ spend
    /// @notice Agent-initiated payment. Never reverts on an encrypted outcome: blocked spends move an encrypted 0.
    /// @dev Flow: Layer 3 plaintext fast-fail -> epoch rollover -> bounded non-reverting vendor gate ->
    ///      FHE policy circuit (FHE.select, no branching on ciphertexts) -> ERC-7984 transfer -> ACL -> event.
    ///      Hard violation (amount > L_tx, or vendor gate false) latches encFrozen until a Passkey unfreeze.
    ///      Soft violation (within L_tx but S_k + amount > L_day, or uint64 overflow) latches encSoftPaused for the
    ///      rest of the current epoch only.
    function spend(
        bytes32 k,
        SpendIntent calldata intent,
        externalEuint64 encAmt,
        bytes calldata inputProof,
        bytes calldata vendorProof
    ) external nonReentrant returns (bytes32 settledHandle) {
        Session storage s = _sessions[k];

        // ---- Layer 3: plaintext fast-fail (all inputs here are already public)
        if (emergencyPaused) revert EmergencyPaused();
        if (!s.active) revert SessionInactive();
        if (msg.sender != s.agentSigner) revert NotAgent();
        if (block.timestamp > intent.deadline) revert Expired();
        if (intent.nonce != s.nonce) revert BadNonce();
        if (block.timestamp < uint256(s.lastTxAt) + s.minCooldownSec) revert Cooldown();
        bytes32 challengeKey = keccak256(abi.encode(k, intent.h402));
        if (usedChallengeHashes[challengeKey]) revert ChallengeReplayed();

        usedChallengeHashes[challengeKey] = true;
        unchecked {
            ++s.nonce;
        }
        s.lastTxAt = uint64(block.timestamp);

        _rollEpochIfDue(k, s);

        // ---- Layer 4A: public vendor gate, bounded and non-reverting
        bool vZk = _callGate(s, k, intent, vendorProof);
        if (!vZk) {
            // vZk is public: branching on it reveals nothing new. Hard violation -> freeze, no transfer, no revert.
            s.encFrozen = _keep(FHE.asEbool(true));
            emit SpendSettled(k, intent.recipient, intent.h402, bytes32(0));
            return bytes32(0);
        }

        // ---- Layer 4B: encrypted policy circuit
        euint64 amt = FHE.fromExternal(encAmt, inputProof);
        euint64 transferred = _settle(s, intent.recipient, amt);

        FHE.allow(transferred, OWNER_VIEWER);
        if (s.auditor != address(0)) FHE.allow(transferred, s.auditor);
        // recipient already has ACL on `transferred` (granted by ERC7984._update). agentSigner gets nothing.

        settledHandle = euint64.unwrap(transferred);
        emit SpendSettled(k, intent.recipient, intent.h402, settledHandle);
    }

    function _settle(Session storage s, address recipient, euint64 amt) private returns (euint64 transferred) {
        ebool withinTx = FHE.le(amt, s.encMaxPerTx);
        (ebool addOk, euint64 newSpent) = FHESafeMath.tryAdd(s.encSpentInWindow, amt);
        ebool withinDay = FHE.and(addOk, FHE.le(newSpent, s.encDailyBudget));
        ebool live = FHE.and(FHE.not(s.encFrozen), FHE.not(s.encSoftPaused));
        ebool ok = FHE.and(live, FHE.and(withinTx, withinDay));

        // Hard: amount above L_tx -> latch until Passkey. Soft: within L_tx but over L_day -> latch for this epoch.
        s.encFrozen = _keep(FHE.or(s.encFrozen, FHE.not(withinTx)));
        s.encSoftPaused = _keep(FHE.or(s.encSoftPaused, FHE.and(withinTx, FHE.not(withinDay))));
        // Counts the AUTHORIZED amount (fails closed if the shared treasury is short).
        s.encSpentInWindow = _keep(FHE.select(ok, newSpent, s.encSpentInWindow));

        euint64 aReq = FHE.select(ok, amt, FHE.asEuint64(0));
        FHE.allowTransient(aReq, address(TOKEN));
        transferred = TOKEN.confidentialTransfer(recipient, aReq);
    }

    function _callGate(
        Session storage s,
        bytes32 k,
        SpendIntent calldata intent,
        bytes calldata vendorProof
    ) private view returns (bool) {
        // Make sure a failure is attributable to the gate, not to a caller-starved gas budget.
        if (gasleft() < (GATE_GAS * 64) / 63 + 5_000) revert InsufficientGasForGate();
        (bool ok, bytes memory ret) = s.vendorGate.staticcall{gas: GATE_GAS}(
            abi.encodeCall(
                IVendorGate.verifyVendor,
                (k, intent.recipient, intent.catId, s.vendorPolicyRoot, vendorProof)
            )
        );
        if (!ok || ret.length != 32) return false;
        return abi.decode(ret, (uint256)) == 1;
    }

    function _rollEpochIfDue(bytes32 k, Session storage s) private {
        uint256 start = s.windowStart;
        if (block.timestamp < start + EPOCH_DURATION) return;
        uint256 elapsedEpochs = (block.timestamp - start) / EPOCH_DURATION;
        s.windowStart = uint64(start + elapsedEpochs * EPOCH_DURATION);
        s.encSpentInWindow = _keep(FHE.asEuint64(0));
        s.encSoftPaused = _keep(FHE.asEbool(false));
        // encFrozen is intentionally NOT cleared: only a Passkey unfreeze clears a hard violation.
        emit EpochRolled(k, s.windowStart);
    }

    // ================================================================ ACL helpers
    function _keep(euint64 v) private returns (euint64) {
        FHE.allowThis(v);
        FHE.allow(v, OWNER_VIEWER);
        return v;
    }

    function _keep(ebool v) private returns (ebool) {
        FHE.allowThis(v);
        FHE.allow(v, OWNER_VIEWER);
        return v;
    }

    // ================================================================ views
    /// @notice Ciphertext handle ids only. Decryptable by ownerViewer alone.
    function getPolicyHandles(bytes32 k)
        external
        view
        returns (bytes32 maxPerTx, bytes32 dailyBudget, bytes32 spentInWindow, bytes32 frozen, bytes32 softPaused)
    {
        Session storage s = _sessions[k];
        return (
            euint64.unwrap(s.encMaxPerTx),
            euint64.unwrap(s.encDailyBudget),
            euint64.unwrap(s.encSpentInWindow),
            ebool.unwrap(s.encFrozen),
            ebool.unwrap(s.encSoftPaused)
        );
    }

    /// @notice Public plaintext metadata of compartment `k`.
    function getSession(bytes32 k)
        external
        view
        returns (
            address agentSigner,
            address vendorGate,
            bytes32 vendorPolicyRoot,
            uint64 windowStart,
            uint64 lastTxAt,
            uint32 minCooldownSec,
            uint64 nonce,
            bool active,
            address auditor
        )
    {
        Session storage s = _sessions[k];
        return (
            s.agentSigner,
            s.vendorGate,
            s.vendorPolicyRoot,
            s.windowStart,
            s.lastTxAt,
            s.minCooldownSec,
            s.nonce,
            s.active,
            s.auditor
        );
    }

    function totalDepositedHandle() external view returns (bytes32) {
        return euint64.unwrap(_encTotalDeposited);
    }
}
