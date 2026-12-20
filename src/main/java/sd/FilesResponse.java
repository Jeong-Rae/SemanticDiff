package sd;

import java.util.List;

record FilesResponse(String repo, String branch, List<FileResponse> files, String token) {}
