import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getErrorMessage, getErrorStatus } from "@/lib/api/get-error-message";
import { useToast } from "@/lib/toast/toast-provider";
import { collectionApi } from "../api/collection.api";

type DeleteCollectionOutcome = {
  /** Id of the deleted collection. */
  id: string;
  /** Number of links the API removed alongside the collection. */
  deletedLinks: number;
  /** True when the collection was already gone (the API answered 404). */
  alreadyGone: boolean;
};

export default function useDeleteCollection() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async (id: string): Promise<DeleteCollectionOutcome> => {
      try {
        const response = await collectionApi.delete(id);
        // The API wraps payloads in `data`; a null result means "older server".
        const deletedLinks = response?.data?.deletedLinks ?? 0;
        return { id, deletedLinks, alreadyGone: false };
      } catch (error) {
        // A 404 means the collection is already gone — the goal is reached, so
        // it is reported as a success instead of an error the user retries.
        if (getErrorStatus(error) === 404) {
          return { id, deletedLinks: 0, alreadyGone: true };
        }
        throw error;
      }
    },
    onSuccess: (result, id) => {
      queryClient.invalidateQueries({ queryKey: ["collections"] });
      queryClient.invalidateQueries({ queryKey: ["collection", id] });
      queryClient.invalidateQueries({ queryKey: ["links"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["search"] });
      queryClient.removeQueries({ queryKey: ["collection", id] });

      if (result.alreadyGone) {
        toast.success(
          "Collection already deleted",
          "It is no longer in your vault.",
        );
        return;
      }

      const removed = result.deletedLinks;
      toast.success(
        "Collection deleted",
        removed > 0
          ? `It and ${removed} ${removed === 1 ? "link" : "links"} were removed.`
          : "It was removed from your vault.",
      );
    },
    onError: (error) => {
      toast.error("Couldn't delete collection", getErrorMessage(error));
    },
  });
}
