const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

const PRECO_POR_KG = 200; // 2,00 Sururotes por kg (valor de exemplo)
const TAXA_BPS = 100;     // 1% (valor de exemplo)

async function main() {
  const [banco, marisqueira, comerciante] = await hre.ethers.getSigners();
  const fabrica = await hre.ethers.getContractFactory("SururoteDigital");
  const contrato = await fabrica.deploy(banco.address, PRECO_POR_KG, TAXA_BPS);
  await contrato.waitForDeployment();
  const endereco = await contrato.getAddress();
  console.log("Contrato implantado em:", endereco);
  console.log("Banco:", banco.address);

  // Na rede local, ja cadastra as contas 1 e 2 para facilitar os testes
  if (hre.network.name === "localhost") {
    await (await contrato.cadastrarMembro(marisqueira.address, 1)).wait();
    await (await contrato.cadastrarMembro(comerciante.address, 2)).wait();
    console.log("Marisqueira de teste:", marisqueira.address);
    console.log("Comerciante de teste:", comerciante.address);
  }

  // Salva endereco, rede e ABI para o site
  const { chainId } = await hre.ethers.provider.getNetwork();
  const { abi } = await hre.artifacts.readArtifact("SururoteDigital");
  const destino = path.join(__dirname, "..", "..", "web", "lib", "contrato.json");
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, JSON.stringify({ endereco, chainId: Number(chainId), abi }, null, 2));
  console.log("Salvo em web/lib/contrato.json");
}

main().catch((erro) => {
  console.error(erro);
  process.exitCode = 1;
});