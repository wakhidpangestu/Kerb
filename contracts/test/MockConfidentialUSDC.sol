// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";

/// @notice TEST ONLY. Local stand-in for the official cUSDCMock (0xbD87...9e78 on BSC Testnet), built on the same
///         OpenZeppelin ERC7984 base so transfer semantics (encrypted-zero on insufficient balance, ACL grants in
///         _update) match. Never deployed to Chain 97.
contract MockConfidentialUSDC is ZamaBscConfig, ERC7984 {
    constructor() ERC7984("Confidential USDC (Local Mock)", "cUSDCMock", "") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mintPlain(address to, uint64 amount) external {
        _mint(to, FHE.asEuint64(amount));
    }
}
