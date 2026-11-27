const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time, loadFixture } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

const MARISQUEIRA = 1;
const COMERCIANTE = 2;
const PRECO = 200; // 2,00 Sururotes por kg
const TAXA = 100;  // 1%

// Implanta o contrato e cadastra uma marisqueira e uma comerciante
async function implantar() {
  const [banco, marisqueira, comerciante, fora] = await ethers.getSigners();
  const Sururote = await ethers.getContractFactory("SururoteDigital");
  const s = await Sururote.deploy(banco.address, PRECO, TAXA);
  await s.cadastrarMembro(marisqueira.address, MARISQUEIRA);
  await s.cadastrarMembro(comerciante.address, COMERCIANTE);
  return { s, banco, marisqueira, comerciante, fora };
}

describe("SururoteDigital", function () {
  it("emite kg x preco na entrega", async function () {
    const { s, marisqueira } = await loadFixture(implantar);
    await s.registrarEntrega(marisqueira.address, 20);
    expect(await s.balanceOf(marisqueira.address)).to.equal(20 * PRECO);
    expect(await s.totalKg()).to.equal(20);
  });

  it("so o banco registra entregas e cadastra membros", async function () {
    const { s, marisqueira, fora } = await loadFixture(implantar);
    await expect(s.connect(fora).registrarEntrega(marisqueira.address, 10))
      .to.be.revertedWithCustomError(s, "AccessControlUnauthorizedAccount");
    await expect(s.connect(fora).cadastrarMembro(fora.address, MARISQUEIRA))
      .to.be.revertedWithCustomError(s, "AccessControlUnauthorizedAccount");
  });

  it("rejeita entrega para quem nao e marisqueira", async function () {
    const { s, comerciante, fora } = await loadFixture(implantar);
    await expect(s.registrarEntrega(comerciante.address, 10)).to.be.revertedWith("marisqueira invalida");
    await expect(s.registrarEntrega(fora.address, 10)).to.be.revertedWith("marisqueira invalida");
  });

  it("respeita o limite de 150 kg por mes", async function () {
    const { s, marisqueira } = await loadFixture(implantar);
    await s.registrarEntrega(marisqueira.address, 100);
    await s.registrarEntrega(marisqueira.address, 50);
    await expect(s.registrarEntrega(marisqueira.address, 1)).to.be.revertedWith("limite mensal excedido");
    await time.increase(30 * 24 * 60 * 60); // avanca 30 dias
    await s.registrarEntrega(marisqueira.address, 1);
  });

  it("paga entre membros e bloqueia quem e de fora", async function () {
    const { s, marisqueira, comerciante, fora } = await loadFixture(implantar);
    await s.registrarEntrega(marisqueira.address, 20); // 40,00
    await s.connect(marisqueira).transfer(comerciante.address, 1250);
    expect(await s.balanceOf(comerciante.address)).to.equal(1250);
    await expect(s.connect(marisqueira).transfer(fora.address, 100)).to.be.revertedWith("fora da comunidade");
  });

  it("membro suspenso nao recebe; reativado volta a receber", async function () {
    const { s, marisqueira, comerciante } = await loadFixture(implantar);
    await s.registrarEntrega(marisqueira.address, 20);
    await s.definirSuspensao(comerciante.address, true);
    await expect(s.connect(marisqueira).transfer(comerciante.address, 100)).to.be.revertedWith("fora da comunidade");
    await s.definirSuspensao(comerciante.address, false);
    await s.connect(marisqueira).transfer(comerciante.address, 100);
  });

  it("resgate queima e calcula a taxa", async function () {
    const { s, marisqueira, comerciante } = await loadFixture(implantar);
    await s.registrarEntrega(marisqueira.address, 20);
    await s.connect(marisqueira).transfer(comerciante.address, 1000);
    await expect(s.connect(comerciante).resgatar(1000))
      .to.emit(s, "Resgatado").withArgs(comerciante.address, 1000, 990, 10);
    expect(await s.balanceOf(comerciante.address)).to.equal(0);
    expect(await s.totalTaxas()).to.equal(10);
  });

  it("marisqueira nao resgata; resgate sem saldo falha", async function () {
    const { s, marisqueira, comerciante } = await loadFixture(implantar);
    await s.registrarEntrega(marisqueira.address, 20);
    await expect(s.connect(marisqueira).resgatar(100)).to.be.revertedWith("so comerciante ativo");
    await expect(s.connect(comerciante).resgatar(100))
      .to.be.revertedWithCustomError(s, "ERC20InsufficientBalance");
  });

  it("taxa acima de 10% e rejeitada", async function () {
    const { s } = await loadFixture(implantar);
    await expect(s.definirParametros(PRECO, 150, 1001)).to.be.revertedWith("taxa acima de 10%");
  });

  it("em circulacao = emitido - resgatado", async function () {
    const { s, marisqueira, comerciante } = await loadFixture(implantar);
    await s.registrarEntrega(marisqueira.address, 30);
    await s.connect(marisqueira).transfer(comerciante.address, 2500);
    await s.connect(comerciante).resgatar(1500);
    const emitido = await s.totalEmitido();
    const resgatado = await s.totalResgatado();
    expect(await s.totalSupply()).to.equal(emitido - resgatado);
  });
});