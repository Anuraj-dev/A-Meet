import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import VideoTile from './VideoTile';

it('opens the per-speaker volume menu without changing call state', () => {
  const onPeerVolumeChange = vi.fn();
  render(
    <VideoTile
      name="Ada"
      videoOn={false}
      showVolumeControl
      peerVolume={0.5}
      onPeerVolumeChange={onPeerVolumeChange}
    />,
  );

  fireEvent.click(screen.getByRole('button'));

  expect(screen.getByText('Output volume')).toBeInTheDocument();
  expect(screen.getByText('50%')).toBeInTheDocument();
  expect(onPeerVolumeChange).not.toHaveBeenCalled();
});

it('starts playback whenever a new stream is attached (e.g. camera turned on later)', () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
  Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', { configurable: true, writable: true, value: null });
  const first = {} as MediaStream;
  const second = {} as MediaStream;
  const { rerender, container } = render(<VideoTile name="Ada" stream={first} videoOn />);
  const callsAfterFirst = play.mock.calls.length;
  expect(callsAfterFirst).toBeGreaterThan(0);

  rerender(<VideoTile name="Ada" stream={second} videoOn />);

  expect(container.querySelector('video')!.srcObject).toBe(second);
  expect(play.mock.calls.length).toBeGreaterThan(callsAfterFirst);
  play.mockRestore();
});

it('can hide its name label when the surrounding UI already shows it', () => {
  const { rerender } = render(<VideoTile name="Ada Lovelace" videoOn={false} />);
  expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
  rerender(<VideoTile name="Ada Lovelace" videoOn={false} hideName />);
  expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument();
});
