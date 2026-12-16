import { fireEvent, render, screen } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import type { RcFile } from 'antd/lib/upload/interface'
import type { TFileInQueue } from '@/refine/bunny/types'

vi.mock('react-icons/md', () => ({ MdFileUpload: () => null }))

import FileUploadProgress from './index'

const makeFileInQueue = (
	override: Partial<TFileInQueue> = {},
): TFileInQueue => ({
	key: 'rc-upload-1',
	file: { name: 'lesson-01.mp4', size: 1024 } as RcFile,
	status: 'active',
	videoId: 'video-guid',
	isEncoding: false,
	encodeProgress: 0,
	uploadProgress: 42,
	...override,
})

describe('FileUploadProgress', () => {
	it('上傳中顯示 active 狀態與實際百分比', () => {
		const { container } = render(
			<FileUploadProgress fileInQueue={makeFileInQueue()} />,
		)
		expect(
			container.querySelector('.ant-progress-status-active'),
		).toBeInTheDocument()
		expect(screen.getByText('42%')).toBeInTheDocument()
	})

	it('上傳失敗（status = exception）要顯示紅色錯誤狀態，不能看起來還在上傳', () => {
		const { container } = render(
			<FileUploadProgress
				fileInQueue={makeFileInQueue({
					status: 'exception',
					errorMessage: 'Network Error',
				})}
			/>,
		)
		expect(
			container.querySelector('.ant-progress-status-exception'),
		).toBeInTheDocument()
		expect(
			container.querySelector('.ant-progress-status-active'),
		).not.toBeInTheDocument()
		expect(screen.getByText(/上傳失敗/)).toBeInTheDocument()
		expect(screen.getByText(/Network Error/)).toBeInTheDocument()
	})

	it('Bunny 編碼失敗要顯示編碼失敗訊息', () => {
		const { container } = render(
			<FileUploadProgress
				fileInQueue={makeFileInQueue({
					status: 'exception',
					isEncoding: true,
					encodeProgress: 35,
					errorMessage: 'Invalid file',
				})}
			/>,
		)
		expect(
			container.querySelector('.ant-progress-status-exception'),
		).toBeInTheDocument()
		expect(screen.getByText(/編碼失敗/)).toBeInTheDocument()
	})

	it('上傳失敗且可重試時顯示「重試」按鈕，按下去呼叫 retry', () => {
		const retry = vi.fn()
		render(
			<FileUploadProgress
				fileInQueue={makeFileInQueue({
					status: 'exception',
					errorMessage: 'Network Error',
					retry,
				})}
			/>,
		)
		fireEvent.click(screen.getByRole('button', { name: /重試/ }))
		expect(retry).toHaveBeenCalledTimes(1)
	})

	it('上傳中、或編碼失敗（沒有 retry）時不顯示重試按鈕', () => {
		const { rerender } = render(
			<FileUploadProgress fileInQueue={makeFileInQueue()} />,
		)
		expect(screen.queryByRole('button', { name: /重試/ })).toBeNull()

		rerender(
			<FileUploadProgress
				fileInQueue={makeFileInQueue({
					status: 'exception',
					isEncoding: true,
					errorMessage: 'Invalid file',
				})}
			/>,
		)
		expect(screen.queryByRole('button', { name: /重試/ })).toBeNull()
	})
})
