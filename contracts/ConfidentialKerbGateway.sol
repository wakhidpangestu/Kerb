// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {KerbVault} from "./KerbVault.sol";
import {IVendorGate} from "./interfaces/IVendorGate.sol";
import {IPasskeyVerifier} from "./interfaces/IPasskeyVerifier.sol";

contract ConfidentialKerbGateway is ZamaBscConfig, ReentrancyGuard {
    enum State {
        None,
        Open,
        Released,
        Refunded
    }

    struct Escrow {
        bytes32 k;
        address merchant;
        uint64 expiry;
        State state;
        euint64 amount;
    }

    struct OpenRequest {
        bytes32 k;
        address merchant;
        uint32 catId;
        bytes32 h402;
        uint64 deadline;
        uint64 nonce;
        uint64 ttl;
    }

    uint64 public constant MAX_TTL = 7 days;
    uint256 public constant GATE_GAS = 50_000;
    bytes32 public constant GATEWAY_DOMAIN = keccak256("KERB_GATEWAY_V1");

    KerbVault public immutable VAULT;
    IERC7984 public immutable TOKEN;
    address public immutable AGENT;

    uint256 public ownerNonce;
    mapping(bytes32 escrowId => Escrow) private _escrows;

    event EscrowOpened(bytes32 indexed escrowId, bytes32 indexed k, address indexed merchant, bytes32 h402, uint64 expiry, bytes32 amountHandle);
    event EscrowRejected(bytes32 indexed escrowId, bytes32 indexed k, bytes32 h402);
    event EscrowReleased(bytes32 indexed escrowId, address indexed merchant, bytes32 transferredHandle, bool byOwner);
    event EscrowRefunded(bytes32 indexed escrowId, bytes32 transferredHandle, bool byOwner);

    error NotAgent();
    error UnknownMerchant();
    error BadTtl();
    error EscrowExists();
    error NotOpen();
    error NotExpired();
    error PasskeyInvalid();
    error ZeroAddress();
    error InsufficientGasForGate();

    constructor(KerbVault vault, address agent) {
        if (address(vault) == address(0) || agent == address(0)) revert ZeroAddress();
        VAULT = vault;
        TOKEN = vault.TOKEN();
        AGENT = agent;
    }

    function openEscrow(
        OpenRequest calldata r,
        externalEuint64 encAmt,
        bytes calldata inputProof,
        bytes calldata gatewayProof,
        bytes calldata merchantProof
    ) external nonReentrant returns (bytes32 escrowId) {
        if (msg.sender != AGENT) revert NotAgent();
        if (r.ttl == 0 || r.ttl > MAX_TTL) revert BadTtl();
        escrowId = escrowIdOf(r.k, r.h402);
        if (_escrows[escrowId].state != State.None) revert EscrowExists();
        if (!_merchantAllowed(r.k, r.merchant, r.catId, merchantProof)) revert UnknownMerchant();

        bytes32 handle = VAULT.spend(
            r.k,
            KerbVault.SpendIntent({recipient: address(this), catId: r.catId, h402: r.h402, deadline: r.deadline, nonce: r.nonce}),
            encAmt,
            inputProof,
            gatewayProof
        );
        if (handle == bytes32(0)) {
            emit EscrowRejected(escrowId, r.k, r.h402);
            return bytes32(0);
        }

        euint64 amount = euint64.wrap(handle);
        FHE.allowThis(amount);
        FHE.allow(amount, r.merchant);
        uint64 expiry = uint64(block.timestamp) + r.ttl;
        _escrows[escrowId] = Escrow({k: r.k, merchant: r.merchant, expiry: expiry, state: State.Open, amount: amount});
        emit EscrowOpened(escrowId, r.k, r.merchant, r.h402, expiry, handle);
    }

    function release(bytes32 escrowId) external nonReentrant {
        if (msg.sender != AGENT) revert NotAgent();
        _release(escrowId, false);
    }

    function ownerRelease(bytes32 escrowId, IPasskeyVerifier.PasskeyProof calldata auth) external nonReentrant {
        _requireOwner(this.ownerRelease.selector, escrowId, auth);
        _release(escrowId, true);
    }

    function refund(bytes32 escrowId) external nonReentrant {
        Escrow storage e = _escrows[escrowId];
        if (e.state != State.Open) revert NotOpen();
        if (block.timestamp <= e.expiry) revert NotExpired();
        _refund(escrowId, e, false);
    }

    function ownerRefund(bytes32 escrowId, IPasskeyVerifier.PasskeyProof calldata auth) external nonReentrant {
        _requireOwner(this.ownerRefund.selector, escrowId, auth);
        Escrow storage e = _escrows[escrowId];
        if (e.state != State.Open) revert NotOpen();
        _refund(escrowId, e, true);
    }

    function ownerChallenge(bytes4 selector, bytes32 escrowId) public view returns (bytes32) {
        return keccak256(abi.encode(GATEWAY_DOMAIN, block.chainid, address(this), selector, ownerNonce, escrowId));
    }

    function escrowIdOf(bytes32 k, bytes32 h402) public view returns (bytes32) {
        return keccak256(abi.encode(address(this), k, h402));
    }

    function getEscrow(bytes32 escrowId)
        external
        view
        returns (bytes32 k, address merchant, uint64 expiry, State state, bytes32 amountHandle)
    {
        Escrow storage e = _escrows[escrowId];
        return (e.k, e.merchant, e.expiry, e.state, euint64.unwrap(e.amount));
    }

    function _release(bytes32 escrowId, bool byOwner) private {
        Escrow storage e = _escrows[escrowId];
        if (e.state != State.Open) revert NotOpen();
        e.state = State.Released;
        FHE.allowTransient(e.amount, address(TOKEN));
        euint64 sent = TOKEN.confidentialTransfer(e.merchant, e.amount);
        FHE.allow(sent, VAULT.OWNER_VIEWER());
        emit EscrowReleased(escrowId, e.merchant, euint64.unwrap(sent), byOwner);
    }

    function _refund(bytes32 escrowId, Escrow storage e, bool byOwner) private {
        e.state = State.Refunded;
        FHE.allowTransient(e.amount, address(TOKEN));
        euint64 sent = TOKEN.confidentialTransfer(address(VAULT), e.amount);
        FHE.allow(sent, VAULT.OWNER_VIEWER());
        emit EscrowRefunded(escrowId, euint64.unwrap(sent), byOwner);
    }

    function _requireOwner(bytes4 selector, bytes32 escrowId, IPasskeyVerifier.PasskeyProof calldata auth) private {
        bytes32 challenge = ownerChallenge(selector, escrowId);
        if (!VAULT.PASSKEY_VERIFIER().verify(challenge, auth, VAULT.passkeyX(), VAULT.passkeyY())) revert PasskeyInvalid();
        unchecked {
            ++ownerNonce;
        }
    }

    function _merchantAllowed(bytes32 k, address merchant, uint32 catId, bytes calldata proof) private view returns (bool) {
        (, address gate, bytes32 root,,,,,,) = VAULT.getSession(k);
        if (gate == address(0)) return false;
        if (gasleft() < (GATE_GAS * 64) / 63 + 5_000) revert InsufficientGasForGate();
        (bool ok, bytes memory ret) =
            gate.staticcall{gas: GATE_GAS}(abi.encodeCall(IVendorGate.verifyVendor, (k, merchant, catId, root, proof)));
        if (!ok || ret.length != 32) return false;
        return abi.decode(ret, (uint256)) == 1;
    }
}
