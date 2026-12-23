-- Point photos can be up to 50 MB (was 5 MB). The app shrinks photos before uploading, so most are far smaller.
update storage.buckets set file_size_limit = 52428800 where id = 'point-photos';
