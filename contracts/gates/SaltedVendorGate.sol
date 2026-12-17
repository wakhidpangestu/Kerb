// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {IVendorGate} from "../interfaces/IVendorGate.sol";

/// @title SaltedVendorGate
/// @notice O(1) salted Keccak-256 commitment allowlist. Zero FHE operations.
/// @dev commitment = keccak256(abi.encode(k, recipient, catId, salt)), salt >= 128 bits of entropy, kept off-chain.
///      Hidden: vendors that have never been paid (their commitments are opaque without the salt).
///      Public once used: recipient, catId, salt of that vendor (calldata), and the boolean answer.
///      Only the vault (whose admin path is Passkey-gated) can write commitments.
contract SaltedVendorGate is IVendorGate {
    address public immutable VAULT;

    mapping(bytes32 policyRoot => mapping(bytes32 commitment => bool)) public isCommitted;

    event CommitmentsSet(bytes32 indexed policyRoot, uint256 count, bool allowed);

    error OnlyVault();

    constructor(address vault) {
        VAULT = vault;
    }

    function setCommitments(bytes32 policyRoot, bytes32[] calldata commitments, bool allowed) external {
        if (msg.sender != VAULT) revert OnlyVault();
        for (uint256 i = 0; i < commitments.length; ++i) {
            isCommitted[policyRoot][commitments[i]] = allowed;
        }
        emit CommitmentsSet(policyRoot, commitments.length, allowed);
    }

    /// @inheritdoc IVendorGate
    function verifyVendor(
        bytes32 k,
        address recipient,
        uint32 catId,
        bytes32 policyRoot,
        bytes calldata proof
    ) external view returns (bool) {
        if (proof.length != 32) return false;
        bytes32 salt = bytes32(proof);
        return isCommitted[policyRoot][keccak256(abi.encode(k, recipient, catId, salt))];
    }

    /// @notice Helper for off-chain tooling and tests.
    function commitmentOf(bytes32 k, address recipient, uint32 catId, bytes32 salt) external pure returns (bytes32) {
        return keccak256(abi.encode(k, recipient, catId, salt));
    }
}
