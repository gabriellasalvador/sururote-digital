require("@nomicfoundation/hardhat-toolbox");
const { vars } = require("hardhat/config");

// A rede Sepolia só é ativada depois da Parte 7
const networks = {};
if (vars.has("SEPOLIA_RPC_URL") && vars.has("SEPOLIA_PRIVATE_KEY")) {
  networks.sepolia = {
    url: vars.get("SEPOLIA_RPC_URL"),
    accounts: [vars.get("SEPOLIA_PRIVATE_KEY")],
  };
}

module.exports = {
  solidity: "0.8.28",
  networks,
};