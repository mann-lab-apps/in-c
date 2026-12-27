import { fireEvent, screen, within } from '@testing-library/react'
import { menuButton } from './App.edit-controls-harness'

export function menuCommand(name: string) {
  const menu = within(screen.getByRole('navigation', { name: '앱 메뉴' }))
  const caption = menu.getByText(name, { selector: '.studio-application-menu__label' })
  const entry = caption.closest<HTMLElement>('.studio-application-menu__entry')!
  return within(entry).getByRole('menuitem', { name })
}

export function chooseMenuCommand(menu: string, name: string) {
  fireEvent.click(menuButton(menu))
  fireEvent.click(menuCommand(name))
}
