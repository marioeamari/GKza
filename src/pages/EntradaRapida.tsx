import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, LoaderCircle } from 'lucide-react'

import { ReceitaCampos } from '@/components/receitas/ReceitaCampos'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/contexts/AuthContext'
import { useReceitaCadastros } from '@/hooks/use-receita-cadastros'
import { apiMessage } from '@/lib/api-error'
import { formatCurrency, getLocalDateStr } from '@/lib/format'
import { categoriaSugerida, receitaVazia, validarReceita } from '@/lib/receitas'
import { receitasService } from '@/services/receitas'

const ULTIMA_CONTA = 'gkza_entrada_rapida_ultima_conta'
const lerUltimaConta = () => {
  try {
    return localStorage.getItem(ULTIMA_CONTA) || ''
  } catch {
    return ''
  }
}

/** Celular: registra o que entrou; a conferência é na página Receitas. */
export default function EntradaRapida() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { contas, categorias, canais, estado, carregar } = useReceitaCadastros()
  const [form, setForm] = useState(() => receitaVazia(getLocalDateStr()))
  const [foto, setFoto] = useState<File | null>(null)
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    if (estado !== 'pronto') return
    const ultima = lerUltimaConta()
    setForm((f) => ({
      ...f,
      conta: f.conta || (contas.some((c) => c.ativa && c.id === ultima) ? ultima : ''),
      categoria: f.categoria || categoriaSugerida(f.tipoOrigem, categorias),
    }))
  }, [estado, contas, categorias])

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault()
    if (enviando) return
    const problema = validarReceita(form, false)
    setErro(problema || '')
    if (problema) return
    setEnviando(true)
    try {
      await receitasService.registrarParaConferir(form, user?.name || '', foto)
      try {
        localStorage.setItem(ULTIMA_CONTA, form.conta)
      } catch {
        /* sem armazenamento: só não lembra a conta */
      }
      navigate('/m', {
        replace: true,
        state: { flash: `Receita de ${formatCurrency(form.valor)} enviada para conferir.` },
      })
    } catch (err) {
      setErro(apiMessage(err, 'Não foi possível enviar. Verifique a internet e tente de novo.'))
      setEnviando(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#FBF8F5] pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
      <div className="mx-auto min-h-screen w-full max-w-md bg-white">
        <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-white px-3 py-3">
          <Button asChild variant="ghost" size="icon" aria-label="Voltar">
            <Link to="/m">
              <ArrowLeft className="h-5 w-5" />
            </Link>
          </Button>
          <div>
            <h1 className="text-base font-black leading-tight">Entrada Rápida</h1>
            <p className="text-xs text-muted-foreground">Vai para conferir em Receitas</p>
          </div>
        </header>
        {estado === 'erro' ? (
          <div className="p-5 text-sm">
            <p>Não foi possível carregar as contas.</p>
            <Button className="mt-3" onClick={carregar}>
              Tentar de novo
            </Button>
          </div>
        ) : (
          <form onSubmit={enviar} className="space-y-4 p-4">
            <ReceitaCampos
              form={form}
              onChange={setForm}
              contas={contas}
              categorias={categorias}
              canais={canais}
              arquivo={foto}
              onArquivo={setFoto}
            />
            {erro && (
              <p role="alert" className="field-error rounded-lg bg-destructive/10 p-2.5">
                {erro}
              </p>
            )}
            <Button
              type="submit"
              className="h-12 w-full bg-success text-base font-extrabold text-white hover:bg-success/90"
              disabled={enviando || estado !== 'pronto'}
            >
              {(enviando || estado === 'carregando') && (
                <LoaderCircle className="mr-2 h-5 w-5 animate-spin" />
              )}
              Enviar receita
            </Button>
          </form>
        )}
      </div>
    </div>
  )
}
