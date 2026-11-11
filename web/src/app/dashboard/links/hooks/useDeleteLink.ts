import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getErrorMessage, getErrorStatus } from "@/lib/api/get-error-message";
import { useToast } from "@/lib/toast/toast-provider";
import { linkApi } from "../api/link.api";

type DeleteLinkResult = {
  /** Id of the deleted link. */
  id: string;
  /** True when the link was already gone (the API answered 404). */
  alreadyGone: boolean;
};

export default function useDeleteLink() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    // The id comes from the mutation variables, never from the response body.
    // `DELETE /links/:id` used to answer with `data: null`, so reading `.id`
    // off the payload threw a TypeError inside onSuccess. React Query routes
    // that throw into onError, so a successful delete reported an error,
    // skipped every cache invalidation and left the link visible in the list.
    mutationFn: async (id: string): Promise<DeleteLinkResult> => {
      try {
        const response = await linkApi.delete(id);
        return { id: response.data?.id ?? id, alreadyGone: false };
      } catch (error) {
        // A 404 means the link is already gone — the goal is reached, so it
        // is reported as a success. Otherwise the dialog would stay open over
        // an item that no longer exists and the list would keep showing it.
        if (getErrorStatus(error) === 404) {
          return { id, alreadyGone: true };
        }
        throw error;
      }
    },
    onSuccess: (result, id) => {
      const targetId = result.id ?? id;

      queryClient.invalidateQueries({ queryKey: ["link", targetId] });
      queryClient.removeQueries({ queryKey: ["link", targetId] });
      queryClient.invalidateQueries({ queryKey: ["links"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["search"] });

      toast.success(
        result.alreadyGone ? "Link already deleted" : "Link deleted",
        result.alreadyGone
          ? "It is no longer in your vault."
          : "It was removed from your vault.",
      );
    },
    onError: (error) => {
      toast.error("Couldn't delete link", getErrorMessage(error));
    },
  });
}
