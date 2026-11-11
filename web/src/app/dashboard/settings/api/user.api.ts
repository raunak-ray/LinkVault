import type { User } from "@/app/(auth)/types";
import api from "@/lib/api/client";
import type { ApiSuccessResponse } from "@/types";

export const userApi = {
  updateMe: async (data: { name?: string }) => {
    const res = await api.patch<ApiSuccessResponse<User>>("/users/me", data);
    return res.data;
  },
  deleteMe: async () => {
    const res =
      await api.delete<
        ApiSuccessResponse<{ deletedLinks: number; deletedCollections: number }>
      >("/users/me");
    return res.data;
  },
};
