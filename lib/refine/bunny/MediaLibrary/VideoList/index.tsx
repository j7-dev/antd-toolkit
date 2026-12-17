import { FC, useState } from 'react'
import Filter from './Filter'
import { useInfiniteList } from '@refinedev/core'
import { Button, Empty, Result, Alert } from 'antd'
import { TBunnyVideo } from '@/refine/bunny/types'
import VideoInfo from './VideoInfo'
import VideoItem from './VideoItem'
import { LoadingCard } from '@/main/components'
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

	const isSearchFetching = isFetching && !isFetchingNextPage

	if (isError) {
		return (
			<Result
				status="error"
				title={t.fetchError}
				subTitle={t.fetchErrorDesc}
			/>
		)
	}

	return (
		<>
			<Alert
				message={t.uploadWarning}
				banner
				className="at-mb-8"
			/>

			<Filter
				setSearch={setSearch}
				disabled={isFetching}
				loading={isSearchFetching}
			/>
			<div className="at-flex">
				<div className="at-flex-1">
					<div
						role="listbox"
						aria-multiselectable={limit !== 1}
						className="at-flex at-px-2 at-flex-wrap at-gap-4"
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
								<div key={index} className="at-w-36" aria-hidden>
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
				<div className="at-w-[28rem]">
					{selectedItems?.length > 0 && (
						<VideoInfo item={selectedItems.slice(-1)[0]} />
					)}
				</div>
			</div>
		</>
	)
}

export default VideoList
