"use strict";
class Dialog {
    constructor(options = {}) {
        this.options = options;
        this.element = document.createElement("div");
        this.element.className = "b3-dialog";
        const container = document.createElement("div");
        container.className = "b3-dialog__container";
        const body = document.createElement("div");
        body.className = "b3-dialog__body";
        container.appendChild(body);
        this.element.appendChild(container);
        document.body.appendChild(this.element);
    }
    destroy() {
        this.element.remove();
        if (typeof this.options.destroyCallback === "function") this.options.destroyCallback();
    }
}
class Menu {
    addItem() {}
    addSeparator() {}
    open() {}
    close() {}
}
module.exports = {Dialog, Menu};
