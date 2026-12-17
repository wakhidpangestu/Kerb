// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

/// @notice TEST ONLY. Vendor gates that misbehave in every way KerbVault must survive without reverting.
contract MaliciousGate {
    enum Mode {
        Revert,
        BurnGas,
        EmptyReturn,
        LongReturn,
        ReturnTwo,
        AlwaysTrue
    }

    Mode public immutable MODE;

    constructor(Mode mode) {
        MODE = mode;
    }

    fallback(bytes calldata) external returns (bytes memory) {
        if (MODE == Mode.Revert) revert("nope");
        if (MODE == Mode.BurnGas) {
            uint256 x;
            while (true) {
                unchecked {
                    ++x;
                }
            }
        }
        if (MODE == Mode.EmptyReturn) return "";
        if (MODE == Mode.LongReturn) return abi.encode(uint256(1), uint256(1));
        if (MODE == Mode.ReturnTwo) return abi.encode(uint256(2));
        return abi.encode(true);
    }
}
