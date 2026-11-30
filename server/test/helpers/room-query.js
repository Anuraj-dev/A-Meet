// A stand-in for a mongoose query on the Room model that works both ways the
// code reads it: `await Room.findOne(...)` and `Room.findOne(...).select(...).lean()`.
export function roomQuery(doc) {
  const result = Promise.resolve(doc);
  const query = {
    select: () => query,
    lean: () => result,
    then: (onFulfilled, onRejected) => result.then(onFulfilled, onRejected),
    catch: (onRejected) => result.catch(onRejected),
  };
  return query;
}
