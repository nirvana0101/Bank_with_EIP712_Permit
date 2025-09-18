// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

interface IERC2612 {
    function permit(
        address owner,
        address spender,
        uint256 value,
        uint256 deadline,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external;
}

contract Bank {
    using SafeERC20 for IERC20;

    mapping(address => uint256) public deposits;
    mapping(address => mapping(address => uint256)) public tokenDeposits;

    event Deposit(address indexed user, address indexed token, uint256 amount);

    function depositWithPermit(
        address tokenAddress,
        uint256 amount,
        uint256 deadline,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external {
        require(block.timestamp <= deadline, "Permit expired");
        
        IERC2612 token = IERC2612(tokenAddress);
        token.permit(msg.sender, address(this), amount, deadline, v, r, s);
        
        IERC20(tokenAddress).safeTransferFrom(msg.sender, address(this), amount);
        
        deposits[msg.sender] += amount;
        tokenDeposits[msg.sender][tokenAddress] += amount;
        
        emit Deposit(msg.sender, tokenAddress, amount);
    }

    function getDeposit(address user, address token) public view returns (uint256) {
        return tokenDeposits[user][token];
    }
}