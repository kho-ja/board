import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SchemaCreator } from './SchemaCreator'

afterEach(() => {
  cleanup()
})

describe('SchemaCreator', () => {
  it('enforces maxLength=64 on the type name input and caps saved names', () => {
    const onSave = vi.fn()
    const onClose = vi.fn()

    render(
      <SchemaCreator isOpen={true} onClose={onClose} onSave={onSave} />,
    )

    const input = screen.getByLabelText('Type Name') as HTMLInputElement
    expect(input.maxLength).toBe(64)

    const longName = 'A'.repeat(80)
    fireEvent.change(input, { target: { value: longName } })
    fireEvent.submit(input.closest('form')!)

    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave.mock.calls[0][0].name).toHaveLength(64)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shows a role="alert" error when submitted without a type name', () => {
    const onSave = vi.fn()

    render(
      <SchemaCreator isOpen={true} onClose={vi.fn()} onSave={onSave} />,
    )

    const input = screen.getByLabelText('Type Name')
    fireEvent.submit(input.closest('form')!)

    expect(screen.getByRole('alert').textContent).toMatch(/provide a type name/i)
    expect(onSave).not.toHaveBeenCalled()
  })
})
