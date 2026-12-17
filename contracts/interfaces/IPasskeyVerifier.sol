// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {WebAuthn} from "@openzeppelin/contracts/utils/cryptography/WebAuthn.sol";

/// @title IPasskeyVerifier
/// @notice Verifies a WebAuthn (Passkey, secp256r1) assertion over a 32-byte challenge.
interface IPasskeyVerifier {
    /// @dev `originIndex` is the byte offset of `"origin":"..."` inside `auth.clientDataJSON`.
    struct PasskeyProof {
        WebAuthn.WebAuthnAuth auth;
        uint256 originIndex;
    }

    /// @return ok true iff the assertion is valid for (challenge, qx, qy), UP=1 and UV=1, rpIdHash and origin match.
    function verify(bytes32 challenge, PasskeyProof calldata proof, bytes32 qx, bytes32 qy) external view returns (bool ok);
}
