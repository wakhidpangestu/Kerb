// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {WebAuthn} from "@openzeppelin/contracts/utils/cryptography/WebAuthn.sol";
import {IPasskeyVerifier} from "../interfaces/IPasskeyVerifier.sol";

/// @title RIP7212PasskeyVerifier
/// @notice Thin wrapper around OpenZeppelin `WebAuthn.verify` (audited library). Signature checking goes through
///         OpenZeppelin `P256`, which calls the secp256r1 precompile at 0x100 (RIP-7212 / BEP-381 on BSC) and falls
///         back to its pure-Solidity implementation when the precompile is absent.
/// @dev OpenZeppelin `WebAuthn.verify` checks type, challenge, signature (low-s), UP, UV (we require it), BE/BS.
///      It does NOT check `rpIdHash` nor `origin`; this wrapper adds both:
///      - `authenticatorData[0:32] == RP_ID_HASH` (sha256 of the relying-party id)
///      - `clientDataJSON[originIndex:]` starts with `"origin":"<expected origin>"` (bounded byte compare, no JSON parsing)
contract RIP7212PasskeyVerifier is IPasskeyVerifier {
    bytes32 public immutable RP_ID_HASH;
    bytes32 public immutable ORIGIN_FIELD_HASH;
    uint256 public immutable ORIGIN_FIELD_LEN;

    constructor(bytes32 rpIdHash, string memory origin) {
        RP_ID_HASH = rpIdHash;
        bytes memory field = abi.encodePacked('"origin":"', origin, '"');
        ORIGIN_FIELD_HASH = keccak256(field);
        ORIGIN_FIELD_LEN = field.length;
    }

    /// @inheritdoc IPasskeyVerifier
    function verify(
        bytes32 challenge,
        PasskeyProof calldata proof,
        bytes32 qx,
        bytes32 qy
    ) external view returns (bool) {
        bytes calldata authData = proof.auth.authenticatorData;
        if (authData.length < 37) return false;
        if (bytes32(authData[0:32]) != RP_ID_HASH) return false;

        bytes calldata cdj = bytes(proof.auth.clientDataJSON);
        uint256 start = proof.originIndex;
        uint256 len = ORIGIN_FIELD_LEN;
        if (start > cdj.length || cdj.length - start < len) return false;
        if (keccak256(cdj[start:start + len]) != ORIGIN_FIELD_HASH) return false;

        // requireUV = true  =>  (flags & 0x05) == 0x05
        return WebAuthn.verify(abi.encodePacked(challenge), proof.auth, qx, qy, true);
    }
}
