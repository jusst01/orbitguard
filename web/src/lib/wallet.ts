import {
  Keypair,
  TransactionBuilder,
} from "@stellar/stellar-sdk";
import {
  getNetwork,
  isConnected as freighterIsConnected,
  requestAccess as freighterRequestAccess,
  signTransaction as freighterSignTransaction,
} from "@stellar/freighter-api";
import { STELLAR_CONFIG } from "./contracts";
import { fundWithFriendbot, type WalletSigner } from "./soroban";

export type WalletKind = "freighter" | "testnet-burner";

export interface ConnectedWallet extends WalletSigner {
  kind: WalletKind;
  label: string;
}

const BURNER_STORAGE_KEY = "orbitguard_testnet_burner_secret_v1";

function formatFreighterError(err: unknown): string {
  if (!err) return "Unknown Freighter error";
  if (typeof err === "string") return err;
  if (typeof err === "object" && "message" in err && typeof err.message === "string") {
    return err.message;
  }
  return JSON.stringify(err);
}

export async function connectFreighterWallet(): Promise<ConnectedWallet> {
  const status = await freighterIsConnected();
  if (status.error || !status.isConnected) {
    throw new Error(
      "Freighter browser extension not detected. Install Freighter or use the 1-Click Testnet Judge Wallet."
    );
  }

  const access = await freighterRequestAccess();
  if (access.error || !access.address) {
    throw new Error(
      access.error
        ? formatFreighterError(access.error)
        : "Freighter access request was rejected."
    );
  }

  const net = await getNetwork();
  if (
    !net.error &&
    net.networkPassphrase &&
    net.networkPassphrase !== STELLAR_CONFIG.networkPassphrase
  ) {
    throw new Error(
      `Freighter is on ${net.network || "another network"}. Switch Freighter to Stellar TESTNET and retry.`
    );
  }

  const address = access.address;
  return {
    kind: "freighter",
    label: "Freighter",
    publicKey: address,
    signTransaction: async (xdrStr: string) => {
      const signed = await freighterSignTransaction(xdrStr, {
        networkPassphrase: STELLAR_CONFIG.networkPassphrase,
        address,
      });
      if (signed.error || !signed.signedTxXdr) {
        throw new Error(
          signed.error
            ? formatFreighterError(signed.error)
            : "Transaction signature cancelled in Freighter."
        );
      }
      return signed.signedTxXdr;
    },
  };
}

export async function connectTestnetJudgeWallet(
  forceNew = false
): Promise<ConnectedWallet> {
  let secret: string | null = null;
  if (typeof window !== "undefined" && !forceNew) {
    secret = window.sessionStorage.getItem(BURNER_STORAGE_KEY);
  }

  const keypair = secret ? Keypair.fromSecret(secret) : Keypair.random();

  if (typeof window !== "undefined") {
    window.sessionStorage.setItem(BURNER_STORAGE_KEY, keypair.secret());
  }

  await fundWithFriendbot(keypair.publicKey());

  return {
    kind: "testnet-burner",
    label: "Testnet Judge Wallet",
    publicKey: keypair.publicKey(),
    signTransaction: async (xdrStr: string) => {
      const tx = TransactionBuilder.fromXDR(
        xdrStr,
        STELLAR_CONFIG.networkPassphrase
      );
      tx.sign(keypair);
      return tx.toXDR();
    },
  };
}

export function restoreSavedJudgeWallet(): ConnectedWallet | null {
  if (typeof window === "undefined") return null;
  const secret = window.sessionStorage.getItem(BURNER_STORAGE_KEY);
  if (!secret) return null;
  try {
    const keypair = Keypair.fromSecret(secret);
    return {
      kind: "testnet-burner",
      label: "Testnet Judge Wallet",
      publicKey: keypair.publicKey(),
      signTransaction: async (xdrStr: string) => {
        const tx = TransactionBuilder.fromXDR(
          xdrStr,
          STELLAR_CONFIG.networkPassphrase
        );
        tx.sign(keypair);
        return tx.toXDR();
      },
    };
  } catch {
    return null;
  }
}

export function clearSavedJudgeWallet(): void {
  if (typeof window !== "undefined") {
    window.sessionStorage.removeItem(BURNER_STORAGE_KEY);
  }
}
