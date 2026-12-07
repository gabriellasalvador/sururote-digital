import { http, createConfig } from "wagmi";
import { hardhat, sepolia } from "wagmi/chains";
import { injected } from "wagmi/connectors";

// Servidor publico e gratuito para ler a Sepolia (nao precisa de conta)
const RPC_SEPOLIA = "https://ethereum-sepolia-rpc.publicnode.com";

export const config = createConfig({
  chains: [hardhat, sepolia],
  connectors: [injected()],
  transports: {
    [hardhat.id]: http(),
    [sepolia.id]: http(RPC_SEPOLIA),
  },
  ssr: true,
});
