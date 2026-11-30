import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useChatAudience, type ChatRecipient } from './useChatAudience';

const bob: ChatRecipient = { id: 'u-bob', name: 'Bob' };
const carol: ChatRecipient = { id: 'u-carol', name: 'Carol' };

function setup(initial: ChatRecipient[]) {
  return renderHook(({ recipients }) => useChatAudience(recipients), {
    initialProps: { recipients: initial },
  });
}

describe('useChatAudience', () => {
  it('sends to everyone when no recipient is chosen', () => {
    const { result } = setup([bob, carol]);
    expect(result.current.target).toEqual({ kind: 'everyone' });
  });

  it('sends privately to the chosen recipient while they are present', () => {
    const { result } = setup([bob, carol]);
    act(() => result.current.choose('u-bob'));
    expect(result.current.target).toEqual({ kind: 'private', recipient: bob });
  });

  it('keeps the audience bound to a recipient who leaves and blocks sending instead of falling back to everyone', () => {
    const { result, rerender } = setup([bob, carol]);
    act(() => result.current.choose('u-bob'));

    rerender({ recipients: [carol] });

    expect(result.current.target).toEqual({ kind: 'departed', recipient: bob });
  });

  it('only sends to everyone again after an explicit choice', () => {
    const { result, rerender } = setup([bob, carol]);
    act(() => result.current.choose('u-bob'));
    rerender({ recipients: [carol] });

    act(() => result.current.choose(null));

    expect(result.current.target).toEqual({ kind: 'everyone' });
  });

  it('resumes the private conversation if the same recipient comes back', () => {
    const { result, rerender } = setup([bob, carol]);
    act(() => result.current.choose('u-bob'));
    rerender({ recipients: [carol] });

    rerender({ recipients: [carol, bob] });

    expect(result.current.target).toEqual({ kind: 'private', recipient: bob });
  });

  it('ignores a choice of someone who is not in the room', () => {
    const { result } = setup([carol]);
    act(() => result.current.choose('u-bob'));
    expect(result.current.target).toEqual({ kind: 'everyone' });
  });
});
