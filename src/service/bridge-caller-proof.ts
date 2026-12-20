import {
    createBridgeCallerProofSession,
    type BridgeCallerProof,
    type BridgeCallerProofSession,
} from "../ecosystem-bridge-kit";

let commonCallerProofSession: BridgeCallerProofSession | null = null;
let commonCallerProofPlugin: unknown;

export function initCommonBridgeCallerProof(plugin: unknown): BridgeCallerProof | undefined {
    if (!commonCallerProofSession || commonCallerProofPlugin !== plugin) {
        commonCallerProofSession?.dispose();
        commonCallerProofPlugin = plugin;
        commonCallerProofSession = createBridgeCallerProofSession(plugin, { source: "common" });
    }
    return commonCallerProofSession.ensureBound();
}

export function clearCommonBridgeCallerProof(plugin: unknown): void {
    if (!commonCallerProofSession) return;
    if (plugin === undefined || plugin === commonCallerProofPlugin) {
        commonCallerProofSession.dispose();
        commonCallerProofSession = null;
        commonCallerProofPlugin = undefined;
    }
}

export function getCommonBridgeCallerProof(): BridgeCallerProof | undefined {
    return commonCallerProofSession?.getProof();
}
