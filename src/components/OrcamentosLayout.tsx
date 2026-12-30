import { Link, Outlet, useNavigate } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { Brand } from '@/components/Brand'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/contexts/AuthContext'

/** Moldura do perfil "Orçamentos": sem o menu do sistema e sem as contagens dele. */
export function OrcamentosLayout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-border/80 bg-background/95 px-4 backdrop-blur">
        <div className="flex items-center gap-4">
          <Brand />
          <Link
            to="/precificacao/orcamentos"
            className="text-sm font-bold text-primary hover:underline"
          >
            Orçamentos
          </Link>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden sm:inline text-sm text-muted-foreground">{user?.name}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              logout()
              navigate('/login')
            }}
          >
            <LogOut className="mr-1 h-4 w-4" /> Sair
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-4">
        <Outlet />
      </main>
    </div>
  )
}
