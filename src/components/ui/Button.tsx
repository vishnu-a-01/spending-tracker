import type { ButtonHTMLAttributes } from 'react'

export type ButtonVariant = 'default' | 'primary' | 'ghost' | 'danger'
export type ButtonSize = 'md' | 'sm' | 'icon'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
}

const variantClasses: Record<ButtonVariant, string> = {
  default:
    'border border-line-strong bg-surface text-ink hover:bg-sunken',
  primary:
    'border border-accent bg-accent text-on-accent hover:opacity-90',
  ghost:
    'border border-transparent bg-transparent text-ink2 hover:bg-sunken hover:text-ink',
  danger:
    'border border-line-strong bg-surface text-crit-ink hover:bg-crit-wash hover:border-crit',
}

const sizeClasses: Record<ButtonSize, string> = {
  md: 'h-8 px-3 text-[13px] rounded-[6px]',
  sm: 'h-[26px] px-2.5 text-[12px] rounded-[6px]',
  icon: 'h-8 w-8 p-0 rounded-[6px]',
}

export function Button({
  variant = 'default',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={[
        'inline-flex items-center justify-center gap-1.5 font-medium whitespace-nowrap transition-colors duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed',
        variantClasses[variant],
        sizeClasses[size],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    />
  )
}
