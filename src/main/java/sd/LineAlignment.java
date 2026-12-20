package sd;

import java.util.ArrayList;
import java.util.List;
import org.eclipse.jgit.diff.Edit;
import org.eclipse.jgit.diff.HistogramDiff;
import org.eclipse.jgit.diff.RawText;
import org.eclipse.jgit.diff.RawTextComparator;
import sd.DiffResponse.Row;

final class LineAlignment {
    private final RawText left;
    private final RawText right;
    private final boolean java;
    private final List<Row> rows = new ArrayList<>();
    // Consumed counts are zero-based source offsets and one-based output line numbers after increment.
    private int oldLine;
    private int newLine;

    private LineAlignment(byte[] before, byte[] after, boolean java) {
        this.left = new RawText(before);
        this.right = new RawText(after);
        this.java = java;
    }

    static List<Row> align(byte[] before, byte[] after, boolean java) {
        return new LineAlignment(before, after, java).align();
    }

    private List<Row> align() {
        for (var edit : new HistogramDiff().diff(RawTextComparator.DEFAULT, left, right)) {
            copyContextUntil(edit.getBeginA());
            pairReplacements(edit);
            appendUnpairedLines(edit);
        }
        copyContextUntil(left.size());
        return rows;
    }

    private void copyContextUntil(int end) {
        while (oldLine < end) rows.add(new Row(++oldLine, ++newLine, "equal"));
    }

    private void pairReplacements(Edit edit) {
        while (oldLine < edit.getEndA() && newLine < edit.getEndB()) {
            String original = left.getString(oldLine);
            String changed = right.getString(newLine);
            boolean indentation = java && !original.equals(changed) && original.strip().equals(changed.strip());
            rows.add(new Row(++oldLine, ++newLine, indentation ? "format" : "update"));
        }
    }

    private void appendUnpairedLines(Edit edit) {
        int endA = edit.getEndA();
        int endB = edit.getEndB();
        if (shouldCloseBlockFirst(edit)) {
            rows.add(new Row(++oldLine, ++newLine, "equal"));
            endA++;
            endB++;
        }
        while (oldLine < endA) rows.add(new Row(++oldLine, null, "delete"));
        while (newLine < endB) rows.add(new Row(null, ++newLine, "insert"));
    }

    // HistogramDiff sometimes anchors on the last of several identical closing braces.
    private boolean shouldCloseBlockFirst(Edit edit) {
        int endA = edit.getEndA();
        int endB = edit.getEndB();
        return java && edit.getType() == Edit.Type.REPLACE
                && (oldLine < endA || newLine < endB) && endA < left.size() && endB < right.size()
                && left.getString(oldLine).strip().equals("}")
                && RawTextComparator.DEFAULT.equals(left, oldLine, right, newLine)
                && RawTextComparator.DEFAULT.equals(left, endA, right, endB);
    }
}
