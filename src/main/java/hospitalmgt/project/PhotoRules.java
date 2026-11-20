package hospitalmgt.project;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Base64;
import java.util.Iterator;

/**
 * Checks an uploaded passport photo on the server and re-saves it in one fixed size.
 * The browser has already checked the face and the background; this makes sure the file is a real
 * JPEG or PNG of the right shape, and re-encoding removes anything hidden inside the file.
 */
public final class PhotoRules {

    // 35 x 45 mm at 300 dpi
    private static final int OUT_WIDTH = 413;
    private static final int OUT_HEIGHT = 531;

    private static final int MAX_BYTES = 600 * 1024;
    private static final int MAX_SIDE = 4000;
    private static final int MIN_WIDTH = 280;
    private static final int MIN_HEIGHT = 360;
    private static final double MIN_RATIO = 0.70; // width divided by height; a passport photo is about 0.78
    private static final double MAX_RATIO = 0.86;

    private PhotoRules() {
    }

    // Takes the photo as a data URL and returns the cleaned one (a 413 x 531 JPEG as a data URL)
    public static String clean(String dataUrl) {
        if (dataUrl == null || dataUrl.isBlank()) {
            throw bad("Choose a photo to upload.");
        }
        String payload;
        if (dataUrl.startsWith("data:image/jpeg;base64,")) {
            payload = dataUrl.substring("data:image/jpeg;base64,".length());
        } else if (dataUrl.startsWith("data:image/png;base64,")) {
            payload = dataUrl.substring("data:image/png;base64,".length());
        } else {
            throw bad("Only JPEG or PNG photos are accepted.");
        }

        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(payload);
        } catch (IllegalArgumentException e) {
            throw bad("The photo could not be read. Try another file.");
        }
        if (bytes.length > MAX_BYTES) {
            throw bad("The photo file is too large.");
        }
        if (!looksLikeJpeg(bytes) && !looksLikePng(bytes)) {
            throw bad("That file is not a real JPEG or PNG image.");
        }

        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            if (in == null) throw bad("That file is not a valid photo.");
            Iterator<ImageReader> readers = ImageIO.getImageReaders(in);
            if (!readers.hasNext()) throw bad("That file is not a valid photo.");

            ImageReader reader = readers.next();
            try {
                String format = reader.getFormatName().toLowerCase();
                if (!format.equals("jpeg") && !format.equals("png")) {
                    throw bad("Only JPEG or PNG photos are accepted.");
                }
                reader.setInput(in, true, true);

                // Look at the size before decoding, so a huge image cannot use up the server's memory
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width > MAX_SIDE || height > MAX_SIDE) {
                    throw bad("The photo is too large in pixels.");
                }
                if (width < MIN_WIDTH || height < MIN_HEIGHT) {
                    throw bad("The photo is too small. It needs at least " + MIN_WIDTH + " by " + MIN_HEIGHT + " pixels.");
                }
                double ratio = (double) width / height;
                if (ratio < MIN_RATIO || ratio > MAX_RATIO) {
                    throw bad("The photo must be an upright passport photo (about 35 by 45 mm).");
                }

                BufferedImage image = reader.read(0);
                return encode(fit(image));
            } finally {
                reader.dispose();
            }
        } catch (IOException e) {
            throw bad("That file could not be read as a photo.");
        }
    }

    private static boolean looksLikeJpeg(byte[] b) {
        return b.length > 3 && (b[0] & 0xFF) == 0xFF && (b[1] & 0xFF) == 0xD8 && (b[2] & 0xFF) == 0xFF;
    }

    private static boolean looksLikePng(byte[] b) {
        return b.length > 4 && (b[0] & 0xFF) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G';
    }

    // Crops from the middle to passport proportions and scales to the fixed size, on a white background
    private static BufferedImage fit(BufferedImage source) {
        double target = (double) OUT_WIDTH / OUT_HEIGHT;
        int w = source.getWidth();
        int h = source.getHeight();
        int cropW = w;
        int cropH = h;
        if ((double) w / h > target) {
            cropW = (int) Math.round(h * target);
        } else {
            cropH = (int) Math.round(w / target);
        }
        int x = (w - cropW) / 2;
        int y = (h - cropH) / 2;

        BufferedImage out = new BufferedImage(OUT_WIDTH, OUT_HEIGHT, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = out.createGraphics();
        try {
            g.setColor(Color.WHITE);
            g.fillRect(0, 0, OUT_WIDTH, OUT_HEIGHT);
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
            g.drawImage(source, 0, 0, OUT_WIDTH, OUT_HEIGHT, x, y, x + cropW, y + cropH, null);
        } finally {
            g.dispose();
        }
        return out;
    }

    private static String encode(BufferedImage image) throws IOException {
        Iterator<ImageWriter> writers = ImageIO.getImageWritersByFormatName("jpeg");
        if (!writers.hasNext()) throw new IOException("No JPEG writer available");

        ImageWriter writer = writers.next();
        ImageWriteParam param = writer.getDefaultWriteParam();
        param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
        param.setCompressionQuality(0.88f);

        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ImageOutputStream out = ImageIO.createImageOutputStream(bytes)) {
            writer.setOutput(out);
            writer.write(null, new IIOImage(image, null, null), param);
        } finally {
            writer.dispose();
        }
        return "data:image/jpeg;base64," + Base64.getEncoder().encodeToString(bytes.toByteArray());
    }

    private static ApiException bad(String message) {
        return new ApiException(400, message);
    }
}