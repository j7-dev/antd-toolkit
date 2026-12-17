import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { useState } from 'react'
import { MediaLibraryContext } from '@/refine/bunny/MediaLibrary/hooks/useProps'
import type { TBunnyVideo } from '@/refine/bunny/types'

vi.mock('@/refine', () => ({
	useBunny: () => ({ bunny_cdn_hostname: 'cdn.example.com' }),
}))

import VideoItem from './index'

const makeVideo = (guid: string, title: string) =>
	({ guid, title, thumbnailFileName: 'thumbnail.jpg' }) as TBunnyVideo

const VIDEOS = [makeVideo('g1', 'Video One'), makeVideo('g2', 'Video Two')]

/** 用真正的 state 包住，讓選取結果能反映在畫面與 onChange */
const Harness = ({
	limit,
	onChange,
}: {
	limit: number
	onChange: (items: TBunnyVideo[]) => void
}) => {
	const [selectedItems, setSelectedItemsState] = useState<TBunnyVideo[]>([])
	const setSelectedItems: React.Dispatch<
		React.SetStateAction<TBunnyVideo[]>
	> = (action) => {
		setSelectedItemsState((prev) => {
			const next = typeof action === 'function' ? action(prev) : action
			onChange(next)
			return next
		})
	}
	return (
		<MediaLibraryContext.Provider
			value={{ selectedItems, setSelectedItems, limit }}
		>
			{VIDEOS.map((item, index) => (
				<VideoItem
					key={item.guid}
					item={item}
					index={index}
					allItems={VIDEOS}
				/>
			))}
		</MediaLibraryContext.Provider>
	)
}

const lastCall = (fn: ReturnType<typeof vi.fn>) =>
	fn.mock.calls[fn.mock.calls.length - 1]?.[0] as TBunnyVideo[]

describe('Bunny VideoItem 選取範圍（wp-power-course#275）', () => {
	it('點影片標題就能選取', () => {
		const onChange = vi.fn()
		render(<Harness limit={1} onChange={onChange} />)
		fireEvent.click(screen.getByText('Video One'))
		expect(lastCall(onChange).map((v) => v.guid)).toEqual(['g1'])
		expect(
			screen.getByRole('option', { name: 'Video One' }).getAttribute(
				'aria-selected',
			),
		).toBe('true')
	})

	it('點縮圖仍可選取，再點一次取消', () => {
		const onChange = vi.fn()
		const { container } = render(<Harness limit={1} onChange={onChange} />)
		const thumbnails = container.querySelectorAll('img')
		fireEvent.click(thumbnails[0])
		expect(lastCall(onChange).map((v) => v.guid)).toEqual(['g1'])
		fireEvent.click(thumbnails[0])
		expect(lastCall(onChange)).toEqual([])
	})

	it('單選模式點第二支會替換，只留 1 個', () => {
		const onChange = vi.fn()
		render(<Harness limit={1} onChange={onChange} />)
		fireEvent.click(screen.getByText('Video One'))
		fireEvent.click(screen.getByText('Video Two'))
		expect(lastCall(onChange).map((v) => v.guid)).toEqual(['g2'])
	})

	it('可用鍵盤 Enter / Space 選取', () => {
		const onChange = vi.fn()
		render(<Harness limit={2} onChange={onChange} />)
		const options = screen.getAllByRole('option')
		expect(options[0].getAttribute('tabindex')).toBe('0')
		fireEvent.keyDown(options[0], { key: 'Enter' })
		fireEvent.keyDown(options[1], { key: ' ' })
		expect(lastCall(onChange).map((v) => v.guid)).toEqual(['g1', 'g2'])
	})

	it('其他按鍵不會觸發選取', () => {
		const onChange = vi.fn()
		render(<Harness limit={1} onChange={onChange} />)
		fireEvent.keyDown(screen.getAllByRole('option')[0], { key: 'a' })
		expect(onChange).not.toHaveBeenCalled()
	})
})
