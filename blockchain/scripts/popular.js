const hre = require("hardhat");
const dados = require("../../web/lib/contrato.json");

// CID da foto de teste enviada para o IPFS pela rota /api/upload
const CID_FOTO_TESTE = "bafkreihorcs44jewcvkfee7iqqpnys54w2cszay6gbpeqnlfqhtznphdsu";
// Hash de exemplo de um comprovante de PIX (na vida real: SHA-256 do PDF do PIX)
const HASH_PIX_EXEMPLO = hre.ethers.sha256(hre.ethers.toUtf8Bytes("comprovante-pix-de-exemplo"));

async function main() {
  const [banco, marisqueira, comerciante] = await hre.ethers.getSigners();
  const contrato = await hre.ethers.getContractAt("SururoteDigital", dados.endereco);

  await (await contrato.connect(banco).registrarEntrega(marisqueira.address, 20, CID_FOTO_TESTE)).wait();
  console.log("Entrega de 20 kg registrada, com a foto da pesagem no IPFS");

  await (await contrato.connect(marisqueira).transfer(comerciante.address, 1250)).wait();
  console.log("Marisqueira pagou 12,50 SURU ao comerciante");

  const idPago = await contrato.totalResgates();
  await (await contrato.connect(comerciante).resgatar(500)).wait();
  await (await contrato.connect(banco).registrarPagamento(idPago, HASH_PIX_EXEMPLO)).wait();
  console.log(`Resgate #${idPago} de 5,00 SURU feito e pago pelo banco (PIX registrado)`);

  const idPendente = await contrato.totalResgates();
  await (await contrato.connect(comerciante).resgatar(300)).wait();
  console.log(`Resgate #${idPendente} de 3,00 SURU feito, aguardando o PIX do banco`);
}

main().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});