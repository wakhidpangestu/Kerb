// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

interface IVendorGate {
    function verifyVendor(
        bytes32 k,
        address recipient,
        uint32 catId,
        bytes32 policyRoot,
        bytes calldata proof
    ) external view returns (bool allowed);
}
