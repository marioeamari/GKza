import { useCallback, useEffect, useState } from 'react'
import { Copy, KeyRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/hooks/use-toast'
import {
  alterarAtivoChave,
  gerarChave,
  listarChaves,
  type ChaveIntegracao,
} from '@/services/lucroVendas'

/**
 * Chaves da integração (ETAPA 6) — só admin. A rotina do Bling envia as vendas
 * com a chave no cabeçalho X-Integracao-Chave. O servidor guarda só o hash: a
 * chave completa aparece UMA vez, logo depois de gerada.
 */
export function IntegracaoChavesCard() {
  const { toast } = useToast()
  const [chaves, setChaves] = useState<ChaveIntegracao[]>([])
  const [nome, setNome] = useState('Rotina Bling')
  const [gerando, setGerando] = useState(false)
  const [novaChave, setNovaChave] = useState('')

  const carregar = useCallback(async () => {
    try {
      setChaves(await listarChaves())
    } catch {
      setChaves([])
    }
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])

  async function gerar() {
    setGerando(true)
    try {
      const r = await gerarChave(nome.trim() || 'Integração')
      setNovaChave(r.chave)
      await carregar()
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Não foi possível gerar',
        description: err instanceof Error ? err.message : undefined,
      })
    } finally {
      setGerando(false)
    }
  }

  async function alternar(c: ChaveIntegracao, ativo: boolean) {
    try {
      await alterarAtivoChave(c.id, ativo)
      await carregar()
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Não foi possível alterar',
        description: err instanceof Error ? err.message : undefined,
      })
    }
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(novaChave)
      toast({ title: 'Chave copiada' })
    } catch {
      toast({ variant: 'destructive', title: 'Copie a chave manualmente' })
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRound className="h-4 w-4" /> Integração de vendas
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          Chaves usadas pela rotina do Bling para enviar as vendas ao Lucro por Canais. A chave só
          aparece uma vez: guarde-a no arquivo gkza.json da skill.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-2">
          <Input
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            className="h-9"
            aria-label="Nome da chave"
          />
          <Button onClick={gerar} disabled={gerando}>
            {gerando ? 'Gerando…' : 'Gerar chave'}
          </Button>
        </div>

        {novaChave && (
          <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3">
            <p className="text-xs text-amber-900">
              Copie agora: esta chave não será mostrada de novo. Se perder, gere outra e desative
              esta.
            </p>
            <div className="flex gap-2">
              <Input
                readOnly
                value={novaChave}
                className="h-9 font-mono text-xs"
                onFocus={(e) => e.target.select()}
              />
              <Button
                variant="outline"
                size="icon"
                className="h-9 w-9"
                onClick={copiar}
                aria-label="Copiar chave"
              >
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setNovaChave('')}>
              Já guardei
            </Button>
          </div>
        )}

        {chaves.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1">Nome</th>
                <th className="py-1">Começa com</th>
                <th className="py-1">Último uso</th>
                <th className="py-1 text-right">Ativa</th>
              </tr>
            </thead>
            <tbody>
              {chaves.map((c) => (
                <tr key={c.id} className="border-t">
                  <td className="py-2">{c.nome}</td>
                  <td className="py-2 font-mono text-xs">{c.prefixo}…</td>
                  <td className="py-2 text-xs text-muted-foreground">
                    {c.ultimo_uso
                      ? new Date(c.ultimo_uso.replace(' ', 'T')).toLocaleString('pt-BR')
                      : 'nunca'}
                  </td>
                  <td className="py-2 text-right">
                    <Switch
                      checked={c.ativo}
                      onCheckedChange={(v) => alternar(c, v)}
                      aria-label={`Ativar ${c.nome}`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  )
}
