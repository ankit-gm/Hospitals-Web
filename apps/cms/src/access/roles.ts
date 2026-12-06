import type { Access } from 'payload';

export const isAdmin: Access = ({ req: { user } }) => user?.role === 'admin';

export const isAdminOrEditor: Access = ({ req: { user } }) =>
  user?.role === 'admin' || user?.role === 'editor';

export const publicReadPublished: Access = ({ req: { user } }) => {
  if (user?.role === 'admin' || user?.role === 'editor') {
    return true;
  }
  return {
    _status: {
      equals: 'published',
    },
  };
};
