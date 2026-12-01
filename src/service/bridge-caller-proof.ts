import {
    bindTrustedBridgeCaller,
    unbindTrustedBridgeCaller,
    type BridgeCallerProof,
} from "../ecosystem-bridge-kit";

let commonCallerProof: BridgeCallerProof | undefined;

export function initCommonBridgeCallerProof(plugin: unknown): BridgeCallerProof | undefined {
    try {
        commonCallerProof = bindTrustedBridgeCaller(plugin);
    } catch {
        commonCallerProof = undefined;
    }
    return commonCallerProof;
}

export function clearCommonBridgeCallerProof(plugin: unknown): void {
    unbindTrustedBridgeCaller(plugin);
    commonCallerProof = undefined;
}

export function getCommonBridgeCallerProof(): BridgeCallerProof | undefined {
    return commonCallerProof;
}
