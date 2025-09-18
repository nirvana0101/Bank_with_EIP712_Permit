const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");

// 测试常量
const TOKEN_NAME = "MyToken";
const TOKEN_SYMBOL = "MTK";
const INITIAL_SUPPLY = ethers.parseEther("1000000");
const DEPOSIT_AMOUNT = ethers.parseEther("100");

// 测试套件
describe("Bank with EIP712 Permit", function () {
  // 部署合约的fixture
  async function deployContractsFixture() {
    const [owner, user] = await ethers.getSigners();

    // 部署MyToken合约
    const MyToken = await ethers.getContractFactory("MyToken");
    const myToken = await MyToken.deploy();

    // 部署Bank合约
    const Bank = await ethers.getContractFactory("Bank");
    const bank = await Bank.deploy();

    return { owner, user, myToken, bank };
  }

  // 测试1: 合约部署
  describe("Deployment", function () {
    it("应该正确部署MyToken合约", async function () {
      const { myToken } = await loadFixture(deployContractsFixture);

      expect(await myToken.name()).to.equal(TOKEN_NAME);
      expect(await myToken.symbol()).to.equal(TOKEN_SYMBOL);
      expect(await myToken.totalSupply()).to.equal(INITIAL_SUPPLY);
    });

    it("应该正确部署Bank合约", async function () {
      const { bank } = await loadFixture(deployContractsFixture);

      expect(await bank.getAddress()).to.be.properAddress;
    });
  });

  // 测试2: 基本功能
  describe("Basic functionality", function () {
    it("用户应该能够接收代币", async function () {
      const { owner, user, myToken } = await loadFixture(deployContractsFixture);
      
      // 从owner转账给user
      const transferAmount = ethers.parseEther("500");
      await myToken.connect(owner).transfer(user.address, transferAmount);

      expect(await myToken.balanceOf(user.address)).to.equal(transferAmount);
    });

    it("应该正确查询存款余额", async function () {
      const { user, bank, myToken } = await loadFixture(deployContractsFixture);

      const deposit = await bank.getDeposit(user.address, await myToken.getAddress());
      expect(deposit).to.equal(0);
    });
  });

  // 测试3: EIP712签名和存款
  describe("EIP712 Permit and Deposit", function () {
    it("应该通过permit完成存款", async function () {
      const { owner, user, myToken, bank } = await loadFixture(deployContractsFixture);

      // 给用户转账一些代币
      await myToken.connect(owner).transfer(user.address, DEPOSIT_AMOUNT * 2n);

      // 准备EIP712签名参数
      const tokenAddress = await myToken.getAddress();
      const bankAddress = await bank.getAddress();
      const deadline = Math.floor(Date.now() / 1000) + 3600; // 1小时后过期

      // 获取chainId
      const chainId = (await ethers.provider.getNetwork()).chainId;

      // 获取nonce
      const nonce = await myToken.nonces(user.address);

      // 构造EIP712签名域
      const domain = {
        name: TOKEN_NAME,
        version: "1",
        chainId: chainId,
        verifyingContract: tokenAddress
      };

      // 定义Permit类型
      const types = {
        Permit: [
          { name: "owner", type: "address" },
          { name: "spender", type: "address" },
          { name: "value", type: "uint256" },
          { name: "nonce", type: "uint256" },
          { name: "deadline", type: "uint256" }
        ]
      };

      // 构造消息
      const message = {
        owner: user.address,
        spender: bankAddress,
        value: DEPOSIT_AMOUNT,
        nonce: nonce,
        deadline: deadline
      };

      // 用户签名
      const signature = await user.signTypedData(domain, types, message);
      const sig = ethers.Signature.from(signature);

      // 记录初始余额
      const initialUserBalance = await myToken.balanceOf(user.address);
      const initialBankBalance = await myToken.balanceOf(bankAddress);

      // 调用depositWithPermit
      await expect(bank.connect(user).depositWithPermit(
        tokenAddress,
        DEPOSIT_AMOUNT,
        deadline,
        sig.v,
        sig.r,
        sig.s
      )).to.emit(bank, "Deposit");

      // 验证余额变化
      expect(await myToken.balanceOf(user.address)).to.equal(initialUserBalance - DEPOSIT_AMOUNT);
      expect(await myToken.balanceOf(bankAddress)).to.equal(initialBankBalance + DEPOSIT_AMOUNT);

      // 验证存款记录
      expect(await bank.getDeposit(user.address, tokenAddress)).to.equal(DEPOSIT_AMOUNT);
      expect(await bank.deposits(user.address)).to.equal(DEPOSIT_AMOUNT);
    });
  });

  // 测试4: 边界条件和错误处理
  describe("Edge cases and error handling", function () {
    it("应该拒绝过期的签名", async function () {
      const { owner, user, myToken, bank } = await loadFixture(deployContractsFixture);

      // 给用户转账
      await myToken.connect(owner).transfer(user.address, DEPOSIT_AMOUNT);

      const tokenAddress = await myToken.getAddress();
      const bankAddress = await bank.getAddress();
      
      // 使用已经过期的时间戳
      const expiredDeadline = Math.floor(Date.now() / 1000) - 3600;

      const chainId = (await ethers.provider.getNetwork()).chainId;
      const nonce = await myToken.nonces(user.address);

      const domain = {
        name: TOKEN_NAME,
        version: "1",
        chainId: chainId,
        verifyingContract: tokenAddress
      };

      const types = {
        Permit: [
          { name: "owner", type: "address" },
          { name: "spender", type: "address" },
          { name: "value", type: "uint256" },
          { name: "nonce", type: "uint256" },
          { name: "deadline", type: "uint256" }
        ]
      };

      const message = {
        owner: user.address,
        spender: bankAddress,
        value: DEPOSIT_AMOUNT,
        nonce: nonce,
        deadline: expiredDeadline
      };

      const signature = await user.signTypedData(domain, types, message);
      const sig = ethers.Signature.from(signature);

      // 应该因为签名过期而失败
      await expect(bank.connect(user).depositWithPermit(
        tokenAddress,
        DEPOSIT_AMOUNT,
        expiredDeadline,
        sig.v,
        sig.r,
        sig.s
      )).to.be.revertedWith("Permit expired");
    });

    it("应该拒绝余额不足的存款", async function () {
      const { user, myToken, bank } = await loadFixture(deployContractsFixture);

      const tokenAddress = await myToken.getAddress();
      const bankAddress = await bank.getAddress();
      const deadline = Math.floor(Date.now() / 1000) + 3600;

      const chainId = (await ethers.provider.getNetwork()).chainId;
      const nonce = await myToken.nonces(user.address);

      const domain = {
        name: TOKEN_NAME,
        version: "1",
        chainId: chainId,
        verifyingContract: tokenAddress
      };

      const types = {
        Permit: [
          { name: "owner", type: "address" },
          { name: "spender", type: "address" },
          { name: "value", type: "uint256" },
          { name: "nonce", type: "uint256" },
          { name: "deadline", type: "uint256" }
        ]
      };

      const message = {
        owner: user.address,
        spender: bankAddress,
        value: DEPOSIT_AMOUNT,
        nonce: nonce,
        deadline: deadline
      };

      const signature = await user.signTypedData(domain, types, message);
      const sig = ethers.Signature.from(signature);

      // 用户没有代币余额，应该失败
      await expect(bank.connect(user).depositWithPermit(
        tokenAddress,
        DEPOSIT_AMOUNT,
        deadline,
        sig.v,
        sig.r,
        sig.s
      )).to.be.reverted; // 由于余额不足，transferFrom会失败
    });

    it("应该防止重放攻击（nonce保护）", async function () {
      const { owner, user, myToken, bank } = await loadFixture(deployContractsFixture);

      // 给用户转账
      await myToken.connect(owner).transfer(user.address, DEPOSIT_AMOUNT * 2n);

      const tokenAddress = await myToken.getAddress();
      const bankAddress = await bank.getAddress();
      const deadline = Math.floor(Date.now() / 1000) + 3600;

      const chainId = (await ethers.provider.getNetwork()).chainId;
      const nonce = await myToken.nonces(user.address);

      const domain = {
        name: TOKEN_NAME,
        version: "1",
        chainId: chainId,
        verifyingContract: tokenAddress
      };

      const types = {
        Permit: [
          { name: "owner", type: "address" },
          { name: "spender", type: "address" },
          { name: "value", type: "uint256" },
          { name: "nonce", type: "uint256" },
          { name: "deadline", type: "uint256" }
        ]
      };

      const message = {
        owner: user.address,
        spender: bankAddress,
        value: DEPOSIT_AMOUNT,
        nonce: nonce,
        deadline: deadline
      };

      const signature = await user.signTypedData(domain, types, message);
      const sig = ethers.Signature.from(signature);

      // 第一次调用应该成功
      await expect(bank.connect(user).depositWithPermit(
        tokenAddress,
        DEPOSIT_AMOUNT,
        deadline,
        sig.v,
        sig.r,
        sig.s
      )).to.emit(bank, "Deposit");

      // 第二次使用相同的签名应该失败（nonce已增加）
      await expect(bank.connect(user).depositWithPermit(
        tokenAddress,
        DEPOSIT_AMOUNT,
        deadline,
        sig.v,
        sig.r,
        sig.s
      )).to.be.reverted; // permit会失败，因为nonce不匹配
    });
  });

  // 测试5: 事件发射
  describe("Events", function () {
    it("应该在成功存款时发射Deposit事件", async function () {
      const { owner, user, myToken, bank } = await loadFixture(deployContractsFixture);

      await myToken.connect(owner).transfer(user.address, DEPOSIT_AMOUNT);

      const tokenAddress = await myToken.getAddress();
      const bankAddress = await bank.getAddress();
      const deadline = Math.floor(Date.now() / 1000) + 3600;

      const chainId = (await ethers.provider.getNetwork()).chainId;
      const nonce = await myToken.nonces(user.address);

      const domain = {
        name: TOKEN_NAME,
        version: "1",
        chainId: chainId,
        verifyingContract: tokenAddress
      };

      const types = {
        Permit: [
          { name: "owner", type: "address" },
          { name: "spender", type: "address" },
          { name: "value", type: "uint256" },
          { name: "nonce", type: "uint256" },
          { name: "deadline", type: "uint256" }
        ]
      };

      const message = {
        owner: user.address,
        spender: bankAddress,
        value: DEPOSIT_AMOUNT,
        nonce: nonce,
        deadline: deadline
      };

      const signature = await user.signTypedData(domain, types, message);
      const sig = ethers.Signature.from(signature);

      // 验证事件发射
      await expect(bank.connect(user).depositWithPermit(
        tokenAddress,
        DEPOSIT_AMOUNT,
        deadline,
        sig.v,
        sig.r,
        sig.s
      )).to.emit(bank, "Deposit")
        .withArgs(user.address, tokenAddress, DEPOSIT_AMOUNT);
    });
  });
});