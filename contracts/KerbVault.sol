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

contract KerbVault is ZamaBscConfig, ReentrancyGuard {
    struct SpendIntent {
        address recipient;
        uint32 catId;
        bytes32 h402;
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

    uint64 public constant EPOCH_DURATION = 86400;
    uint256 public constant GATE_GAS = 50_000;
    bytes32 public constant ADMIN_DOMAIN = keccak256("KERB_ADMIN_V1");

    IERC7984 public immutable TOKEN;
    IPasskeyVerifier public immutable PASSKEY_VERIFIER;
    address public immutable OWNER_VIEWER;

    bytes32 public passkeyX;
    bytes32 public passkeyY;
    uint256 public adminNonce;
    bool public emergencyPaused;
    mapping(bytes32 challengeKey => bool) public usedChallengeHashes;

    euint64 private _encTotalDeposited;
    mapping(bytes32 k => Session) private _sessions;

    event SessionConfigured(bytes32 indexed k, address indexed agentSigner, address vendorGate, bytes32 vendorPolicyRoot);
    event SessionUnfrozen(bytes32 indexed k);
    event EmergencyPauseSet(bool paused);
    event AuditorSet(bytes32 indexed k, address indexed auditor);
    event PasskeyRotated(bytes32 qx, bytes32 qy);
    event TreasuryDeposited(address indexed from, bytes32 transferredHandle);
    event EpochRolled(bytes32 indexed k, uint64 windowStart);
    event SpendSettled(bytes32 indexed k, address indexed recipient, bytes32 indexed h402, bytes32 settledHandle);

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

    function setVendorCommitments(
        SaltedVendorGate gate,
        bytes32 policyRoot,
        bytes32[] calldata commitments,
        bool allowed,
        IPasskeyVerifier.PasskeyProof calldata auth
    ) external nonReentrant {
        bytes32 paramsHash = keccak256(abi.encode(address(gate), policyRoot, commitments, allowed));
        _requirePasskey(this.setVendorCommitments.selector, paramsHash, auth);
        if (address(gate) == address(0)) revert ZeroAddress();
        gate.setCommitments(policyRoot, commitments, allowed);
    }

    function unfreezeSession(bytes32 k, IPasskeyVerifier.PasskeyProof calldata auth) external nonReentrant {
        _requirePasskey(this.unfreezeSession.selector, keccak256(abi.encode(k)), auth);
        Session storage s = _sessions[k];
        if (!s.active) revert SessionInactive();
        s.encFrozen = _keep(FHE.asEbool(false));
        s.encSoftPaused = _keep(FHE.asEbool(false));
        emit SessionUnfrozen(k);
    }

    function setEmergencyPause(bool paused, IPasskeyVerifier.PasskeyProof calldata auth) external nonReentrant {
        _requirePasskey(this.setEmergencyPause.selector, keccak256(abi.encode(paused)), auth);
        emergencyPaused = paused;
        emit EmergencyPauseSet(paused);
    }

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

    function spend(
        bytes32 k,
        SpendIntent calldata intent,
        externalEuint64 encAmt,
        bytes calldata inputProof,
        bytes calldata vendorProof
    ) external nonReentrant returns (bytes32 settledHandle) {
        Session storage s = _sessions[k];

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

        if (!_callGate(s, k, intent, vendorProof)) {
            s.encFrozen = _keep(FHE.asEbool(true));
            emit SpendSettled(k, intent.recipient, intent.h402, bytes32(0));
            return bytes32(0);
        }

        euint64 amt = FHE.fromExternal(encAmt, inputProof);
        euint64 transferred = _settle(s, intent.recipient, amt);

        FHE.allow(transferred, OWNER_VIEWER);
        if (s.auditor != address(0)) FHE.allow(transferred, s.auditor);

        settledHandle = euint64.unwrap(transferred);
        emit SpendSettled(k, intent.recipient, intent.h402, settledHandle);
    }

    function adminChallenge(bytes4 selector, bytes32 paramsHash) public view returns (bytes32) {
        return keccak256(abi.encode(ADMIN_DOMAIN, block.chainid, address(this), selector, adminNonce, paramsHash));
    }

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

    function _requirePasskey(bytes4 selector, bytes32 paramsHash, IPasskeyVerifier.PasskeyProof calldata auth) private {
        bytes32 challenge = adminChallenge(selector, paramsHash);
        if (!PASSKEY_VERIFIER.verify(challenge, auth, passkeyX, passkeyY)) revert PasskeyInvalid();
        unchecked {
            ++adminNonce;
        }
    }

    function _settle(Session storage s, address recipient, euint64 amt) private returns (euint64 transferred) {
        ebool withinTx = FHE.le(amt, s.encMaxPerTx);
        (ebool addOk, euint64 newSpent) = FHESafeMath.tryAdd(s.encSpentInWindow, amt);
        ebool withinDay = FHE.and(addOk, FHE.le(newSpent, s.encDailyBudget));
        ebool live = FHE.and(FHE.not(s.encFrozen), FHE.not(s.encSoftPaused));
        ebool ok = FHE.and(live, FHE.and(withinTx, withinDay));

        s.encFrozen = _keep(FHE.or(s.encFrozen, FHE.not(withinTx)));
        s.encSoftPaused = _keep(FHE.or(s.encSoftPaused, FHE.and(withinTx, FHE.not(withinDay))));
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
        if (gasleft() < (GATE_GAS * 64) / 63 + 5_000) revert InsufficientGasForGate();
        (bool ok, bytes memory ret) = s.vendorGate.staticcall{gas: GATE_GAS}(
            abi.encodeCall(IVendorGate.verifyVendor, (k, intent.recipient, intent.catId, s.vendorPolicyRoot, vendorProof))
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
        emit EpochRolled(k, s.windowStart);
    }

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
}
