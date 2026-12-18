// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {WebAuthn} from "@openzeppelin/contracts/utils/cryptography/WebAuthn.sol";
import {IPasskeyVerifier} from "../interfaces/IPasskeyVerifier.sol";

contract RIP7212PasskeyVerifier is IPasskeyVerifier {
    uint256 private constant MIN_AUTH_DATA_LENGTH = 37;

    bytes32 public immutable RP_ID_HASH;
    bytes32 public immutable ORIGIN_FIELD_HASH;
    uint256 public immutable ORIGIN_FIELD_LEN;

    error InvalidRelyingParty();

    constructor(bytes32 rpIdHash, string memory origin) {
        if (rpIdHash == bytes32(0) || bytes(origin).length == 0) revert InvalidRelyingParty();
        RP_ID_HASH = rpIdHash;
        bytes memory field = abi.encodePacked('"origin":"', origin, '"');
        ORIGIN_FIELD_HASH = keccak256(field);
        ORIGIN_FIELD_LEN = field.length;
    }

    function verify(
        bytes32 challenge,
        PasskeyProof calldata proof,
        bytes32 qx,
        bytes32 qy
    ) external view returns (bool) {
        bytes calldata authData = proof.auth.authenticatorData;
        if (authData.length < MIN_AUTH_DATA_LENGTH) return false;
        if (bytes32(authData[0:32]) != RP_ID_HASH) return false;

        bytes calldata cdj = bytes(proof.auth.clientDataJSON);
        uint256 start = proof.originIndex;
        uint256 len = ORIGIN_FIELD_LEN;
        if (start > cdj.length || cdj.length - start < len) return false;
        if (keccak256(cdj[start:start + len]) != ORIGIN_FIELD_HASH) return false;

        return WebAuthn.verify(abi.encodePacked(challenge), proof.auth, qx, qy, true);
    }
}
