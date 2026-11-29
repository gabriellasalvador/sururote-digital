const hre = require("hardhat");
const dados = require("../../web/lib/contrato.json");

async function main() {
  const [banco, marisqueira, comerciante] = await hre.ethers.getSigners();
  const contrato = await hre.ethers.getContractAt("SururoteDigital", dados.endereco);

  await (await contrato.connect(banco).registrarEntrega(marisqueira.address, 20)).wait();
  console.log("Entrega de 20 kg registrada para a marisqueira (40,00 SURU)");

  await (await contrato.connect(marisqueira).transfer(comerciante.address, 1250)).wait();
  console.log("Marisqueira pagou 12,50 SURU ao comerciante");
}

main().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});