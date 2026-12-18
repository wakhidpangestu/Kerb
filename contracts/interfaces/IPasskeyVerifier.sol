// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {WebAuthn} from "@openzeppelin/contracts/utils/cryptography/WebAuthn.sol";

interface IPasskeyVerifier {
    struct PasskeyProof {
        WebAuthn.WebAuthnAuth auth;
        uint256 originIndex;
    }

    function verify(bytes32 challenge, PasskeyProof calldata proof, bytes32 qx, bytes32 qy) external view returns (bool ok);
}
