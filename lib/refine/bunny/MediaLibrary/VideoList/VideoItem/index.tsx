import { useState } from 'react'
import { TBunnyVideo, useBunny } from '@/refine'
import { SimpleImage, CheckIcon } from '@/main/components'
import { useLocale } from '@/main/components/LocaleProvider'
import { Typography, message } from 'antd'
import { uniqBy } from 'lodash-es'
import { useProps } from '@/refine/bunny/MediaLibrary/hooks'

const PREVIEW_FILENAME = 'preview.webp'
const { Text } = Typography

/**
 * 單一影片卡片
 *
 * 整張卡片（縮圖 + 標題）都是選取範圍（issue wp-power-course#275）：
 * 以前只有縮圖掛 onClick，點標題沒有反應。
 * 卡片本身是 role="option"，可用 Tab 聚焦、Enter / Space 選取，Shift 連選行為與滑鼠相同。
 */
const VideoItem = ({
	item,
	allItems,
	index,
}: {
	item: TBunnyVideo
	allItems: TBunnyVideo[]
	index: number
}) => {
	const t = useLocale('BunnyModule')
	const { selectedItems, setSelectedItems, limit } = useProps()
	const { bunny_cdn_hostname } = useBunny()
	const [filename, setFilename] = useState(item?.thumbnailFileName)
	const isSelected = selectedItems?.some(
		(selectedVideo) => selectedVideo.guid === item.guid,
	)

	/**
	 * 切換選取狀態
	 *
	 * @param shiftKey 是否按住 Shift（連續選取）
	 */
	const toggleSelect = (shiftKey: boolean) => {
		// 上一個選中的
		const prevSelected = selectedItems?.length
			? selectedItems?.slice(-1)?.[0]
			: null

		const prevSelectedIndex = allItems.findIndex(
			(v) => v.guid === prevSelected?.guid,
		) // 沒找到會返回 -1
		// 確保 prevSelectedIndex 不會是-1
		const formattedPrevSelectedIndex =
			prevSelectedIndex === -1 ? 0 : prevSelectedIndex

		if (shiftKey && formattedPrevSelectedIndex !== index) {
			// 從上一個選中的 item 開始選擇到 這個 item
			setSelectedItems((prev) => {
				// 確定開始和結束的索引
				const start = Math.min(formattedPrevSelectedIndex, index)
				const end = Math.max(formattedPrevSelectedIndex, index)
				const newSelected = allItems.slice(start, end + 1)
				return uniqBy([...prev, ...newSelected], 'guid')
			})
			return
		}

		if (isSelected) {
			setSelectedItems((prev) => prev.filter((v) => v.guid !== item.guid))
		} else {
			if (limit && selectedItems.length >= limit) {
				message.warning({
					key: 'limit',
					content: t.maxVideosExceeded(limit),
				})
				setSelectedItems((prev) => [...prev.slice(1), item])
				return
			}
			setSelectedItems((prev) => [...prev, item])
		}
	}

	const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
		toggleSelect(e.shiftKey)
	}

	const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
		if (e.key !== 'Enter' && e.key !== ' ') return
		// 避免 Space 捲動頁面、Enter 觸發外層表單送出
		e.preventDefault()
		toggleSelect(e.shiftKey)
	}

	return (
		<div
			role="option"
			aria-selected={isSelected}
			aria-label={item.title}
			tabIndex={0}
			onClick={handleClick}
			onKeyDown={handleKeyDown}
			className="at-w-full xl:at-w-36 at-min-w-0 at-relative at-cursor-pointer at-rounded-md focus-visible:at-outline focus-visible:at-outline-2 focus-visible:at-outline-offset-4 focus-visible:at-outline-blue-500"
		>
			<SimpleImage
				onMouseEnter={() => {
					setFilename(PREVIEW_FILENAME)
				}}
				onMouseLeave={() => {
					setFilename(item?.thumbnailFileName)
				}}
				className={`at-rounded-md at-overflow-hidden at-cursor-pointer ${
					isSelected
						? 'at-outline at-outline-4 at-outline-yellow-300 at-outline-offset-1'
						: ''
				}`}
				loadingClassName="at-text-sm at-text-gray-500 at-font-bold"
				src={`https://${bunny_cdn_hostname}/${item.guid}/${filename}`}
			/>
			<Text
				className={`at-text-xs at-select-none ${
					isSelected ? 'at-font-bold at-text-gray-900' : 'at-text-gray-800'
				}`}
				ellipsis
			>
				{item.title}
			</Text>
			{isSelected && (
				<div className="at-bg-white at-absolute at--top-2 at--right-2 at-z-30 at-size-6 at-rounded-full at-flex at-items-center at-justify-center">
					<CheckIcon className="at-size-5 [&_path]:at-fill-yellow-300" />
				</div>
			)}
		</div>
	)
}

export default VideoItem
