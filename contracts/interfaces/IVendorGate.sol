// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

/// @title IVendorGate
/// @notice O(1) vendor allowlist check used by KerbVault before any FHE work.
/// @dev Called by KerbVault through a bounded STATICCALL. Any revert, out-of-gas, or return value that is not
///      exactly `abi.encode(true)` is treated as `vZk = false` (hard violation). Implementations must be pure lookups:
///      the answer is public (anyone can replay the call), so it must not depend on secret state.
interface IVendorGate {
    /// @param k          compartment id
    /// @param recipient  payee (public in calldata)
    /// @param catId      spend category (public in calldata)
    /// @param policyRoot compartment's vendor policy version
    /// @param proof      gate-specific proof (SaltedVendorGate: abi.encode(bytes32 salt))
    /// @return allowed   true only if (k, recipient, catId) is committed under policyRoot
    function verifyVendor(
        bytes32 k,
        address recipient,
        uint32 catId,
        bytes32 policyRoot,
        bytes calldata proof
    ) external view returns (bool allowed);
}
