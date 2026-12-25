import { generateCompose, generateThreadSummary } from "./ai";
import {
  createChannel,
  deleteChannel,
  getChannel,
  listChannels,
  updateChannel,
} from "./channel";
import { getInvitionDEtails } from "./invitations";
import { inviteMember } from "./members";
import {
  createMessage,
  deleteMessage,
  listMessages,
  listThreads,
  saveMessage,
  subscribeMessage,
  toggleReaction,
  unsaveMessage,
  unsubscribeMessage,
  updateMessage,
} from "./message";
import {
  cancelOrganizationInvitation,
  createOrganization,
  leaveOrganization,
  listOrganizationInvitations,
  listOrganizationMembers,
  listOrganizationSavedMessages,
  listOrganizationSubscribedMessages,
  listOrganizations,
  removeOrganizationMember,
  updateOrganization,
  updateOrganizationMemberRole,
} from "./organization";
import { createRealtimeToken } from "./realtime";
import {
  addMembersToTeam,
  createTeam,
  deleteTeam,
  getTeam,
  listTeamMembers,
  listTeams,
  removeMemberFromTeam,
  updateTeam,
} from "./team";
import { getCurrentUser, listMentionUsers } from "./user";

export const router = {
  user: {
    get: getCurrentUser,
    mention: listMentionUsers,
  },
  realtime: {
    token: createRealtimeToken,
  },
  organization: {
    list: listOrganizations,
    create: createOrganization,
    update: updateOrganization,
    leave: leaveOrganization,
    members: {
      invite: inviteMember,
      list: listOrganizationMembers,
      updateRole: updateOrganizationMemberRole,
      remove: removeOrganizationMember,
    },
    invitations: {
      list: listOrganizationInvitations,
      cancel: cancelOrganizationInvitation,
    },
    savedMessages: {
      list: listOrganizationSavedMessages,
    },
    subscribedMessages: {
      list: listOrganizationSubscribedMessages,
    },
  },
  team: {
    create: createTeam,
    list: listTeams,
    get: getTeam,
    update: updateTeam,
    delete: deleteTeam,
    members: {
      list: listTeamMembers,
      add: addMembersToTeam,
      remove: removeMemberFromTeam,
    },
  },
  channel: {
    create: createChannel,
    list: listChannels,
    get: getChannel,
    update: updateChannel,
    delete: deleteChannel,
  },
  message: {
    create: createMessage,
    list: listMessages,
    update: updateMessage,
    delete: deleteMessage,
    save: saveMessage,
    unsave: unsaveMessage,
    subscribe: subscribeMessage,
    unsubscribe: unsubscribeMessage,
    threads: {
      list: listThreads,
    },
    reaction: {
      toggle: toggleReaction,
    },
  },
  ai: {
    compose: {
      generate: generateCompose,
    },
    threads: {
      summary: {
        generate: generateThreadSummary,
      },
    },
  },
  invitation: {
    get: getInvitionDEtails,
  },
};
