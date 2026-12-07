import type { Abi } from "viem";
import dados from "./contrato.json";

export const contrato = {
  address: dados.endereco as `0x${string}`,
  abi: dados.abi as Abi,
};

export const chainIdContrato = dados.chainId as 31337 | 11155111;

// Bloco em que o contrato foi publicado: o historico e buscado a partir dele.
// Na Sepolia isso e obrigatorio, porque os servidores publicos recusam buscas desde o bloco 0.
export const blocoInicial = BigInt((dados as { blocoInicial?: number }).blocoInicial ?? 0);
