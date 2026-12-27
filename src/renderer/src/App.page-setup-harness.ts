import { fireEvent, screen } from '@testing-library/react'

// Query the current numeric field again after a draft change or workspace remount.
export const pdfMarginInput = () => screen.getByRole('spinbutton', { name: 'PDF 여백 mm' })

export function changePdfMargin(value: string) {
  fireEvent.change(pdfMarginInput(), { target: { value } })
  fireEvent.blur(pdfMarginInput())
}
