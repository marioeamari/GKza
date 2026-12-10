// Polyfills de storage em memória para o vitest: o ambiente padrão é 'node',
// que não tem localStorage/sessionStorage, e alguns módulos testados acessam
// essas APIs no topo do arquivo. Implementação simples e sem dependências.
// Fonte da regra: pedido "CORREÇÃO DOS TESTES — continuação", item D.1.

class StorageEmMemoria {
  private store: Record<string, string> = {}

  get length(): number {
    return Object.keys(this.store).length
  }

  getItem(chave: string): string | null {
    return Object.prototype.hasOwnProperty.call(this.store, chave) ? this.store[chave] : null
  }

  setItem(chave: string, valor: string): void {
    this.store[chave] = String(valor)
  }

  removeItem(chave: string): void {
    delete this.store[chave]
  }

  clear(): void {
    this.store = {}
  }

  key(indice: number): string | null {
    const chaves = Object.keys(this.store)
    return indice >= 0 && indice < chaves.length ? chaves[indice] : null
  }
}

if (typeof globalThis.localStorage === 'undefined') {
  globalThis.localStorage = new StorageEmMemoria() as unknown as Storage
}

if (typeof globalThis.sessionStorage === 'undefined') {
  globalThis.sessionStorage = new StorageEmMemoria() as unknown as Storage
}
