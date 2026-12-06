import '@testing-library/jest-dom';
import React from 'react';

jest.mock('next/link', () => {
  return function MockLink({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) {
    return React.createElement('a', { href, ...rest }, children);
  };
});
