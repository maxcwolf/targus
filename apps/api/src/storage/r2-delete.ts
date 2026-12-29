/** The most keys one R2 `delete` takes. */
const keysPerDelete = 1000;

/** Delete the objects, however many. Keys without an object are ignored. */
export async function deleteFromR2(bucket: R2Bucket, keys: readonly string[]): Promise<void> {
  for (let start = 0; start < keys.length; start += keysPerDelete) {
    await bucket.delete(keys.slice(start, start + keysPerDelete));
  }
}
