// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {IVendorGate} from "../interfaces/IVendorGate.sol";

contract SaltedVendorGate is IVendorGate {
    uint256 private constant SALT_PROOF_LENGTH = 32;

    address public immutable VAULT;

    mapping(bytes32 policyRoot => mapping(bytes32 commitment => bool)) public isCommitted;

    event CommitmentsSet(bytes32 indexed policyRoot, uint256 count, bool allowed);

    error OnlyVault();
    error ZeroAddress();

    modifier onlyVault() {
        if (msg.sender != VAULT) revert OnlyVault();
        _;
    }

    constructor(address vault) {
        if (vault == address(0)) revert ZeroAddress();
        VAULT = vault;
    }

    function setCommitments(bytes32 policyRoot, bytes32[] calldata commitments, bool allowed) external onlyVault {
        for (uint256 i = 0; i < commitments.length; ++i) {
            isCommitted[policyRoot][commitments[i]] = allowed;
        }
        emit CommitmentsSet(policyRoot, commitments.length, allowed);
    }

    function verifyVendor(
        bytes32 k,
        address recipient,
        uint32 catId,
        bytes32 policyRoot,
        bytes calldata proof
    ) external view returns (bool) {
        if (proof.length != SALT_PROOF_LENGTH) return false;
        bytes32 salt = bytes32(proof);
        return isCommitted[policyRoot][_commitment(k, recipient, catId, salt)];
    }

    function commitmentOf(bytes32 k, address recipient, uint32 catId, bytes32 salt) external pure returns (bytes32) {
        return _commitment(k, recipient, catId, salt);
    }

    function _commitment(bytes32 k, address recipient, uint32 catId, bytes32 salt) private pure returns (bytes32) {
        return keccak256(abi.encode(k, recipient, catId, salt));
    }
}
