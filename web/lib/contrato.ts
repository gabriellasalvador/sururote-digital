import type { Abi } from "viem";
import dados from "./contrato.json";

export const contrato = {
  address: dados.endereco as `0x${string}`,
  abi: dados.abi as Abi,
};

export const chainIdContrato = dados.chainId as 31337 | 11155111;