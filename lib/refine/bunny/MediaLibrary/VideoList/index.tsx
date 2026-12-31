import { FC, useState } from 'react'
import Filter from './Filter'
import { useInfiniteList } from '@refinedev/core'
import { Button, Empty, Result, Alert } from 'antd'
import { TBunnyVideo } from '@/refine/bunny/types'
import VideoInfo from './VideoInfo'
import VideoItem from './VideoItem'
import { LoadingCard } from '@/main/components'
import { MediaDetailPanel } from '@/main/components/MediaDetailPanel'
import { useIsWideScreen } from '@/main/hooks/useIsWideScreen'
import { useBunny } from '@/refine'
import { useProps } from '@/refine/bunny/MediaLibrary/hooks'
import { useLocale } from '@/main/components/LocaleProvider'

const PAGE_SIZE = 50

const VideoList: FC = () => {
	const t = useLocale('BunnyModule')
	const { selectedItems, limit } = useProps()
	const { bunny_library_id, bunny_stream_api_key, bunny_cdn_hostname } =
		useBunny()
	const [search, setSearch] = useState('')
	const isWide = useIsWideScreen()

	const {
		data,
		isError,
		hasNextPage,
		fetchNextPage,
		isFetchingNextPage,
		isFetching,
	} = useInfiniteList<TBunnyVideo>({
		dataProviderName: 'bunny-stream',
		resource: `${bunny_library_id}/videos`,
		pagination: {
			pageSize: PAGE_SIZE,
		},
		filters: [
			{
				field: 'search',
				operator: 'eq',
				value: search,
			},
		],
		queryOptions: {
			enabled:
				!!bunny_library_id && !!bunny_stream_api_key && !!bunny_cdn_hostname,
		} as any,
	})

	const allItems = ([] as TBunnyVideo[]).concat(
		...(data?.pages ?? []).map((page: any) => page?.data || []),
	)

	// 詳情顯示最後選取的那一支
	const activeItem = selectedItems?.slice(-1)[0]

	const isSearchFetching = isFetching && !isFetchingNextPage

	if (isError) {
		return (
			<Result status="error" title={t.fetchError} subTitle={t.fetchErrorDesc} />
		)
	}

	return (
		<>
			<Alert message={t.uploadWarning} banner className="at-mb-8" />

			<Filter
				setSearch={setSearch}
				disabled={isFetching}
				loading={isSearchFetching}
			/>
			<div className="at-flex">
				<div className="at-flex-1 at-min-w-0">
					<div
						role="listbox"
						aria-multiselectable={limit !== 1}
						className="at-grid at-grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] xl:at-flex xl:at-flex-wrap at-px-2 at-gap-4"
					>
						{!isSearchFetching &&
							allItems.map((item, index) => (
								<VideoItem
									key={item.guid}
									item={item}
									index={index}
									allItems={allItems}
								/>
							))}

						{(isFetching || isFetchingNextPage) &&
							new Array(PAGE_SIZE).fill(0).map((_, index) => (
								<div key={index} className="at-w-full xl:at-w-36" aria-hidden>
									<LoadingCard />
									<LoadingCard className="at-h-3 !at-p-0 at-rounded-sm">
										&nbsp;
									</LoadingCard>
								</div>
							))}
					</div>

					{!allItems?.length && !isFetching && (
						<Empty className="at-my-24" description={t.noVideos} />
					)}

					{hasNextPage && (
						<div className="at-text-center at-mt-8">
							<Button
								type="link"
								onClick={() => fetchNextPage()}
								disabled={isFetching}
								loading={isFetchingNextPage}
							>
								{t.showMore}
							</Button>
						</div>
					)}
				</div>
				{/* 沒有選取時不佔位，清單用滿整個寬度 */}
				{isWide && activeItem && (
					<div className="at-w-[28rem] at-shrink-0">
						<VideoInfo item={activeItem} />
					</div>
				)}
			</div>
			{!isWide && activeItem && (
				<MediaDetailPanel
					title={activeItem.title}
					viewText={t.viewDetail}
					hideText={t.hideDetail}
				>
					<VideoInfo item={activeItem} />
				</MediaDetailPanel>
			)}
		</>
	)
}

export default VideoList
