import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import { MediaDetailPanel } from './index'

describe('MediaDetailPanel（wp-power-course#469 #485）', () => {
	it('預設只顯示檔名與按鈕，不顯示詳情', () => {
		render(
			<MediaDetailPanel title="photo.jpg">
				<p>詳情內容</p>
			</MediaDetailPanel>,
		)
		expect(screen.getByText('photo.jpg')).toBeInTheDocument()
		expect(screen.queryByText('詳情內容')).toBeNull()
	})

	it('點按鈕展開與收合，aria-expanded 同步', () => {
		render(
			<MediaDetailPanel title="photo.jpg" viewText="看" hideText="收">
				<p>詳情內容</p>
			</MediaDetailPanel>,
		)
		const button = screen.getByRole('button')
		fireEvent.click(button)
		expect(screen.getByText('詳情內容')).toBeInTheDocument()
		expect(button.getAttribute('aria-expanded')).toBe('true')
		expect(button.textContent).toContain('收')
		fireEvent.click(button)
		expect(screen.queryByText('詳情內容')).toBeNull()
		expect(button.getAttribute('aria-expanded')).toBe('false')
	})

	it('語系物件沒有提供文字時使用繁體中文', () => {
		render(
			<MediaDetailPanel title="a" viewText={undefined} hideText={undefined}>
				x
			</MediaDetailPanel>,
		)
		expect(screen.getByRole('button').textContent).toContain('查看詳情')
	})
})
