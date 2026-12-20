package sd;

record GitChange(FileResponse file, String oldMode, String mode, String oldHash, String hash) {
    String id() { return file.id(); }
    String path() { return file.path(); }
    boolean isConflict() { return file.status().equals("U"); }
    boolean isSubmodule() { return oldMode.equals("160000") || mode.equals("160000"); }
    boolean isAddition() { return oldMode.equals("000000"); }
    boolean isDeletion() { return mode.equals("000000"); }
}
