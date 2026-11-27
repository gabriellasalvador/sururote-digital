// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

contract SururoteDigital is ERC20, AccessControl {
    bytes32 public constant BANCO_ROLE = keccak256("BANCO_ROLE");

    enum Tipo { Nenhum, Marisqueira, Comerciante }

    mapping(address => Tipo) public tipoMembro;
    mapping(address => bool) public suspenso;

    // marisqueira => mes => kg entregues naquele mes
    mapping(address => mapping(uint256 => uint256)) public kgNoMes;

    uint256 public precoPorKg;          // em unidades: 100 = 1 Sururote
    uint256 public limiteMensalKg = 150;
    uint256 public taxaResgateBps;      // 100 = 1%

    uint256 public totalKg;
    uint256 public totalEmitido;
    uint256 public totalResgatado;      // Sururotes queimados
    uint256 public totalTaxas;          // parte retida pelo banco

    event MembroCadastrado(address indexed conta, Tipo tipo);
    event MembroSuspenso(address indexed conta, bool suspenso);
    event EntregaRegistrada(address indexed marisqueira, uint256 kg, uint256 valor, uint256 mes);
    event Resgatado(address indexed comerciante, uint256 valor, uint256 liquido, uint256 taxa);
    event ParametrosAtualizados(uint256 precoPorKg, uint256 limiteMensalKg, uint256 taxaResgateBps);

    constructor(address banco, uint256 _precoPorKg, uint256 _taxaResgateBps)
        ERC20("Sururote Digital", "SURU")
    {
        _grantRole(DEFAULT_ADMIN_ROLE, banco);
        _grantRole(BANCO_ROLE, banco);
        precoPorKg = _precoPorKg;
        taxaResgateBps = _taxaResgateBps;
    }

    // 2 casas decimais: 1050 = 10,50 Sururotes
    function decimals() public pure override returns (uint8) {
        return 2;
    }

    // "Mes" aproximado: muda a cada 30 dias
    function mesAtual() public view returns (uint256) {
        return block.timestamp / 30 days;
    }

    function cadastrarMembro(address conta, Tipo tipo) external onlyRole(BANCO_ROLE) {
        require(tipo != Tipo.Nenhum, "tipo invalido");
        tipoMembro[conta] = tipo;
        emit MembroCadastrado(conta, tipo);
    }

    function definirSuspensao(address conta, bool valor) external onlyRole(BANCO_ROLE) {
        suspenso[conta] = valor;
        emit MembroSuspenso(conta, valor);
    }

    function definirParametros(uint256 preco, uint256 limiteKg, uint256 taxaBps)
        external onlyRole(BANCO_ROLE)
    {
        require(taxaBps <= 1000, "taxa acima de 10%");
        precoPorKg = preco;
        limiteMensalKg = limiteKg;
        taxaResgateBps = taxaBps;
        emit ParametrosAtualizados(preco, limiteKg, taxaBps);
    }

    function registrarEntrega(address marisqueira, uint256 kg) external onlyRole(BANCO_ROLE) {
        require(tipoMembro[marisqueira] == Tipo.Marisqueira && !suspenso[marisqueira], "marisqueira invalida");
        require(kg > 0, "kg invalido");
        uint256 mes = mesAtual();
        require(kgNoMes[marisqueira][mes] + kg <= limiteMensalKg, "limite mensal excedido");

        uint256 valor = kg * precoPorKg;
        kgNoMes[marisqueira][mes] += kg;
        totalKg += kg;
        totalEmitido += valor;
        _mint(marisqueira, valor);
        emit EntregaRegistrada(marisqueira, kg, valor, mes);
    }

    function resgatar(uint256 valor) external {
        require(tipoMembro[msg.sender] == Tipo.Comerciante && !suspenso[msg.sender], "so comerciante ativo");
        uint256 taxa = (valor * taxaResgateBps) / 10_000;
        uint256 liquido = valor - taxa;   // o banco paga isto em reais
        totalResgatado += valor;
        totalTaxas += taxa;
        _burn(msg.sender, valor);         // reverte se o saldo for insuficiente
        emit Resgatado(msg.sender, valor, liquido, taxa);
    }

    // Trava: transferencias so entre membros ativos
    function _update(address from, address to, uint256 valor) internal override {
        bool emissao = from == address(0);
        bool queima = to == address(0);
        if (!emissao && !queima) {
            require(_ativo(from) && _ativo(to), "fora da comunidade");
        }
        super._update(from, to, valor);
    }

    function _ativo(address conta) private view returns (bool) {
        return tipoMembro[conta] != Tipo.Nenhum && !suspenso[conta];
    }
}