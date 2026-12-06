const hre = require("hardhat");
const fs = require("fs");
const path = require("path");
const dados = require("../../web/lib/contrato.json");

// CID da foto de teste da pesagem, enviada para o IPFS pela rota /api/upload
const CID_FOTO_TESTE = "bafybeibr3crishxoyqiax4gr2g3ipyifmeriraphtaxqnbkek2wofcdory";
// PDF de um comprovante de PIX FICTICIO, usado na demonstracao
const ARQUIVO_PIX_TESTE = path.join(__dirname, "..", "dados-teste", "comprovante-pix-teste.pdf");

// SHA-256 do PDF do comprovante (o mesmo calculo que o site faz no navegador)
function hashDoComprovante() {
  if (fs.existsSync(ARQUIVO_PIX_TESTE)) {
    return hre.ethers.sha256(fs.readFileSync(ARQUIVO_PIX_TESTE));
  }
  console.log("Aviso: comprovante-pix-teste.pdf nao encontrado, usando um hash de exemplo");
  return hre.ethers.sha256(hre.ethers.toUtf8Bytes("comprovante-pix-de-exemplo"));
}

async function main() {
  const [banco, marisqueira, comerciante] = await hre.ethers.getSigners();
  const contrato = await hre.ethers.getContractAt("SururoteDigital", dados.endereco);
  const hashPix = hashDoComprovante();

  await (await contrato.connect(banco).registrarEntrega(marisqueira.address, 20, CID_FOTO_TESTE)).wait();
  console.log("Entrega de 20 kg registrada, com a foto da pesagem no IPFS");

  await (await contrato.connect(marisqueira).transfer(comerciante.address, 1250)).wait();
  console.log("Marisqueira pagou 12,50 SURU ao comerciante");

  const idPago = await contrato.totalResgates();
  await (await contrato.connect(comerciante).resgatar(500)).wait();
  await (await contrato.connect(banco).registrarPagamento(idPago, hashPix)).wait();
  console.log(`Resgate #${idPago} de 5,00 SURU feito e pago pelo banco`);
  console.log(`Hash do comprovante do PIX: ${hashPix}`);

  const idPendente = await contrato.totalResgates();
  await (await contrato.connect(comerciante).resgatar(300)).wait();
  console.log(`Resgate #${idPendente} de 3,00 SURU feito, aguardando o PIX do banco`);
}

main().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});