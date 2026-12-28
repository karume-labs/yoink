import { useMemo, useState } from "react";
import { FlatList, TouchableOpacity, View } from "react-native";
import { IconRotateClockwise, IconTrash } from "tabler-icons-react-native";
import { useShallow } from "zustand/react/shallow";
import { DownloadCard } from "@/components/core/DownloadCard";
import { Icon } from "@/components/ui/icon";
import { OptionChips } from "@/components/ui/segmented";
import { Text } from "@/components/ui/text";
import { CreditLine } from "@/features/credits/components/CreditLine";
import { useCredit } from "@/features/credits/gate";
import { openVideoFile } from "@/features/downloads/services/openVideo";
import {
  removeJob,
  retryAllFailed,
  retryJob,
} from "@/features/downloads/services/queue";
import type { DownloadJob } from "@/features/downloads/types";
import { useDownloadStore } from "@/stores/downloadStore";

type QueueFilter = "all" | "active" | "failed" | "done";

const FILTER_OPTIONS: { value: QueueFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "failed", label: "Failed" },
  { value: "done", label: "Done" },
];

const ACTIVE_STATUSES = [
  "queued",
  "extracting",
  "downloading",
  "saving",
  "retrying",
];

export default function QueueScreen() {
  const [filter, setFilter] = useState<QueueFilter>("all");
  const creditActive = filter === "all";
  const { item: credit, dismiss: dismissCredit } = useCredit(
    "queue_empty",
    creditActive,
  );
  const jobs = useDownloadStore(
    useShallow((state) => Object.values(state.jobs)),
  );
  const removeCompleted = useDownloadStore((state) => state.removeCompleted);
  const removeFailed = useDownloadStore((state) => state.removeFailed);

  const counts = useMemo(() => {
    const active = jobs.filter((job) =>
      ACTIVE_STATUSES.includes(job.status),
    ).length;
    const failed = jobs.filter((job) => job.status === "error").length;
    const done = jobs.filter((job) => job.status === "complete").length;
    return { all: jobs.length, active, failed, done };
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    const matching = jobs.filter((job) => {
      if (filter === "active") return ACTIVE_STATUSES.includes(job.status);
      if (filter === "failed") return job.status === "error";
      if (filter === "done") return job.status === "complete";
      return true;
    });
    const priority = (job: DownloadJob) => {
      if (["extracting", "downloading", "saving"].includes(job.status))
        return 0;
      if (job.status === "queued" || job.status === "retrying") return 1;
      if (job.status === "error") return 2;
      return 3;
    };
    return matching.sort((a, b) => {
      const diff = priority(a) - priority(b);
      if (diff !== 0) return diff;
      return (b.createdAt ?? 0) - (a.createdAt ?? 0);
    });
  }, [jobs, filter]);

  const handleRetry = (job: DownloadJob) => {
    retryJob(job.id);
  };

  const emptyLabel = () => {
    switch (filter) {
      case "active":
        return "No active downloads";
      case "failed":
        return "No failed downloads";
      case "done":
        return "Nothing completed yet";
      default:
        return "No downloads yet.\nPaste a link on the Home tab to get started.";
    }
  };

  const showCredit = creditActive && filteredJobs.length === 0 && credit;

  return (
    <View className="flex-1 bg-background">
      <View className="border-b border-border px-4 py-3">
        <OptionChips
          options={FILTER_OPTIONS.map((option) => ({
            value: option.value,
            label: `${option.label}${counts[option.value] > 0 ? ` (${counts[option.value]})` : ""}`,
          }))}
          value={filter}
          onChange={setFilter}
        />

        <View className="mt-3 flex-row flex-wrap gap-2">
          {counts.failed > 0 && (
            <>
              <TouchableOpacity
                onPress={retryAllFailed}
                className="flex-row items-center gap-2 rounded-md bg-popover p-2"
              >
                <Icon
                  as={IconRotateClockwise}
                  size={15}
                  className="text-foreground"
                />
                <Text variant="caption" className="text-foreground">
                  Retry all failed
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={removeFailed}
                className="flex-row items-center gap-2 rounded-md bg-popover p-2"
              >
                <Icon as={IconTrash} size={15} className="text-destructive" />
                <Text variant="caption" className="text-destructive">
                  Clear failed
                </Text>
              </TouchableOpacity>
            </>
          )}
          {counts.done > 0 && (
            <TouchableOpacity
              onPress={removeCompleted}
              className="flex-row items-center gap-2 rounded-md bg-popover p-2"
            >
              <Icon
                as={IconTrash}
                size={15}
                className="text-muted-foreground"
              />
              <Text variant="caption" className="text-muted-foreground">
                Clear completed
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <FlatList
        data={filteredJobs}
        keyExtractor={(item) => item.id}
        contentContainerClassName="p-4 gap-3 pb-8"
        ListEmptyComponent={
          <View className="flex-1 items-center justify-center px-2 pt-20">
            <Text
              variant="body"
              className="text-center leading-5 text-muted-foreground"
            >
              {emptyLabel()}
            </Text>
            {showCredit ? (
              <CreditLine
                item={credit}
                onDismiss={dismissCredit}
                className="mt-8 w-full"
              />
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <DownloadCard
            platform={item.platform}
            title={item.title}
            author={item.author}
            coverUrl={item.coverUrl}
            status={item.status}
            progress={item.progress}
            error={item.error}
            attempts={item.attempts}
            totalItems={item.totalItems}
            completedItems={item.completedItems}
            onRetry={() => handleRetry(item)}
            onRemove={() => removeJob(item.id)}
            onOpen={
              item.localUri
                ? () =>
                    openVideoFile(
                      item.localUri as string,
                      item.assetId ?? null,
                      item.mediaType,
                    )
                : undefined
            }
          />
        )}
      />
    </View>
  );
}
