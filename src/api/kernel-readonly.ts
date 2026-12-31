// 薄适配：只读内核传输实现归位共享 kit `core/lv-kernel-readonly.ts`（T-W2-17）。
// 保留常用既有导出名与最小传输面（读存储 / SELECT / 笔记本投影）。
import {
    createKernelReadonlyTransport as createSharedKernelReadonlyTransport,
    type KernelReadonlyApiLike,
    type KernelReadonlyFetchResponseLike,
    type KernelReadonlyNotebook,
    type KernelReadonlyStorageObjectLike,
    type KernelReadonlyStorageState,
    type KernelReadonlyTransport as SharedKernelReadonlyTransport,
} from "../libs/core/lv-kernel-readonly";

export type {
    KernelReadonlyApiLike,
    KernelReadonlyNotebook,
    KernelReadonlyStorageObjectLike,
    KernelReadonlyStorageState,
};

/** 兼容旧名：传输只依赖 ok / status / text。 */
export type KernelReadonlyResponseLike = KernelReadonlyFetchResponseLike;

export type KernelReadonlyTransport = Pick<
    SharedKernelReadonlyTransport,
    "readStorage" | "sqlRows" | "notebookAccess"
>;

export function createKernelReadonlyTransport(api: KernelReadonlyApiLike): KernelReadonlyTransport {
    const transport = createSharedKernelReadonlyTransport(api);
    return {
        readStorage: transport.readStorage,
        sqlRows: transport.sqlRows,
        notebookAccess: transport.notebookAccess,
    };
}
