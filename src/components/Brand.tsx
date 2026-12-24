import { cn } from '@/lib/utils'

export function Brand({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <img src="/icone.svg" alt="GKza" className="h-10 w-10 shrink-0 rounded-xl" />
      {!compact && (
        <div className="leading-tight">
          <p className="text-[15px] font-extrabold tracking-tight text-foreground">
            GKza
          </p>
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
            Gestão & Marketplaces
          </p>
        </div>
      )}
    </div>
  )
}
