import { useEffect } from 'react'
import { CloudUploadOutlined } from '@ant-design/icons'
import { notification } from 'antd'
import FileUploadProgress from '@/refine/bunny/MediaLibraryNotification/FileUploadProgress'
import { atom, useAtom } from 'jotai'
import {
	TBunnyVideo,
	TFileInQueue,
	useBunny,
	useListVideo,
} from '@/refine/bunny'
import { useInvalidate } from '@refinedev/core'
import { useColor } from '@/main'
import { syncEncodeStatus } from './utils'

/**
 * 上傳佇列的全域狀態
 * 使用 jotai 管理上傳中的檔案狀態
 */
export const filesInQueueAtom = atom<TFileInQueue[]>([])

// 每 30 秒去問 BUNNY 上傳 & 編碼進度
const REFETCH_INTERVAL = 30000 // 30 秒

export const MediaLibraryNotification = () => {
	const { colorPrimary } = useColor()
	const { bunny_library_id } = useBunny()
	const invalidate = useInvalidate()
	const [filesInQueue, setFilesInQueue] = useAtom(filesInQueueAtom)

	// 只要還有檔案在 Bunny 編碼中（且沒有失敗）就輪詢
	const enabled = filesInQueue.some(
		(fileInQueue) =>
			fileInQueue.isEncoding && fileInQueue.status !== 'exception',
	)

	const { data, isFetching } = useListVideo({
		queryOptions: {
			enabled,
			refetchInterval: REFETCH_INTERVAL,
		} as any,
	})

	const items: TBunnyVideo[] = (data as any)?.data || []

	// upload indicator
	useEffect(() => {
		if (filesInQueue?.length) {
			notification.open({
				key: 'bunny-files-uploading',
				icon: <CloudUploadOutlined style={{ color: colorPrimary }} />,
				message: '檔案上傳中',
				description: (
					<>
						{filesInQueue?.map((fileInQueue) => (
							<FileUploadProgress
								key={`${fileInQueue?.key}-${new Date().getTime()}`}
								fileInQueue={fileInQueue}
							/>
						))}
					</>
				),
				duration: null,
				onClose: () => {
					if (!setFilesInQueue) return
					// @ts-ignore
					setFilesInQueue([])
				},
			})
		} else {
			notification.destroy('bunny-files-uploading')
		}
	}, [filesInQueue])

	useEffect(() => {
		if (!isFetching) {
			setFilesInQueue((prev) => {
				const { next: newFilesInQueue, hasCompleted } = syncEncodeStatus(
					prev,
					items,
				)

				// 如果已經有編碼完成的 invalidate
				if (hasCompleted) {
					invalidate({
						dataProviderName: 'bunny-stream',
						resource: `${bunny_library_id}/videos`,
						invalidates: ['list'],
					})
				}

				return newFilesInQueue
			})
		}
	}, [isFetching])

	return <></>
}
