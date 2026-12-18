// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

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

    error Nope();

    constructor(Mode mode) {
        MODE = mode;
    }

    fallback(bytes calldata) external returns (bytes memory) {
        if (MODE == Mode.Revert) revert Nope();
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
