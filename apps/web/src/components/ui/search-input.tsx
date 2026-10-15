import { Search } from 'lucide-react'
import { Input, type InputProps } from './input'

/** Campo de busca com `<search>` à esquerda. */
export function SearchInput({ placeholder = 'Buscar', ...props }: Omit<InputProps, 'icon' | 'type'>) {
  return <Input type="search" icon={Search} placeholder={placeholder} {...props} />
}
