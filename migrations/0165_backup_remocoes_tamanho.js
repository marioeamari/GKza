/**
 * 0165 — backup_remocoes.dados_json com espaço para o registro inteiro.
 *
 * Toda exclusão grava antes uma cópia do que vai sair. Um preço aprovado guarda a
 * conta completa (todas as taxas do canal) e pode passar do limite do campo; aí a
 * cópia era recusada e o produto não saía. Só aumenta o limite, não mexe em dado.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('backup_remocoes')
    const campo = col.fields.getByName('dados_json')
    if (!campo || campo.max >= 2000000) return
    campo.max = 2000000
    app.save(col)
  },
  (_app) => {
    // Não volta: diminuir o limite impediria guardar as cópias grandes.
  },
)
